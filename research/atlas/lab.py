"""ATLAS isolated Windows trials. Only frozen, public fixtures enter published receipts."""
from pathlib import Path
import hashlib,sys,os,subprocess,json,time,random,tempfile,contextlib,shutil
from functools import lru_cache
from build_atlas import ROOT,P,out,exclusive
import safety as s
from safety import MB,home,snap,sha,write,utc
import inference as orig

HOST=os.environ['COMPUTERNAME'].upper()
dest=ROOT/'results'/HOST
dest.mkdir(parents=True,exist_ok=True)
pins={**orig.models,'q4':('Qwen3-4B-Instruct-2507-Q4_K_M.gguf','3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597')}
def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=True).encode()).hexdigest()
def manifest(root=home):
    m=json.loads(subprocess.check_output(['powershell.exe','-NoProfile','-File',str(P.parent/'inventory.ps1'),str(root)],encoding='utf8'))
    if not m['disk'] or m['host'].upper()!=HOST:raise ValueError('hardware identification')
    for k in ['pageFiles','tools']:m.pop(k,None)
    m.update(at=utc(),revision=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),load=snap(),reserve=s.reserve,threshold=s.threshold,storageQuota=s.budget,diskFloor=s.freeFloor,python=sys.version.split()[0],backend='b12774',compiler='MSVC /O2 /MD C++17',isa=json.loads(subprocess.check_output([home/'calibrate.exe','isa'])))
    write(dest/('host-'+root.drive[0]+'.json'),m)
    return m

@lru_cache(None)
def device(drive):
    m=manifest(Path(drive+'/'))
    if not m['isa']['avx2'] or not m['isa'].get('avxVnni'):raise RuntimeError('unsupported CPU plugin')
    return m['disk']['Number'],m['media'],m['bus']

def files_for(model):
    name,pin=pins[model]
    p=home/'models'/name
    if not p.exists():p=Path('.nxllm-dev/models').resolve()/name
    return p,pin

@lru_cache(None)
def verified(path,expected,size,stamp):
    if sha(path)!=expected:raise ValueError('GGUF pin mismatch')
    return expected

def get_model(model):
    path,pin=files_for(model)
    st=path.stat()
    verified(path,pin,st.st_size,st.st_mtime_ns)
    return path,pin

def prompt(model,text):
    if model in ('dense','sparse'):return orig.prompt(model,text)
    return orig.prompt('dense',text)+('<think>\n\n</think>\n\n' if model=='qmoe' else '')

def need(model,mode,cap,ctx):
    if model in orig.models:return orig.need(dict(model=model,mode=mode,cap=cap,ctx=ctx,policy='lru'))
    return ((3200 if model=='q4' else (19000 if mode in 'AB' else 1550+cap)) + ctx//4)*MB

def guard():
    if s.stop.exists() or (home/'PAUSE').exists():raise RuntimeError('STOP or PAUSE present')
@lru_cache(None)
def binary(folder):
    return {p.name:sha(p) for p in folder.iterdir() if p.suffix in ['.exe','.dll']}

def fail(name,err,j):
    with (dest/'failures.jsonl').open('a',encoding='utf8') as f:
        f.write(json.dumps(dict(host=HOST,at=utc(),trial=name,reason=str(err).split('\\')[0][:150],job=j,load=snap()))+'\n')

def run(model,mode,policy,cap,text,n,ctx,folder,*,state='',chat=False,wait=6,batch=32,interrupt=0):
    guard()
    if mode not in ['A','B','L','M'] or (mode in 'LM' and model not in ['sparse','qmoe']):raise ValueError('mode')
    if mode in 'LM' and (cap<64 or cap>8192):raise ValueError('pool')
    path,pin=get_model(model)
    disk,medium,bus=device(path.drive)
    exe=out/('standard' if mode in 'AB' else 'direct')/'atlas.exe'
    if not exe.is_file():raise RuntimeError('Build first')
    body=prompt(model,text)
    inp=folder/'input.txt';inp.write_bytes(body.encode())
    stream=folder/'logits.nxlg'
    kv=folder/'prefix.kv'
    key=digest([pin,binary(exe.parent),body,ctx,batch,4,'seq0'])
    validated=0
    if state=='restore':
        start=time.perf_counter()
        if json.loads((folder/'state.json').read_text())!=[key,sha(kv)]:raise ValueError('state validation')
        validated=(time.perf_counter()-start)*1000
    args=[exe,mode,policy,cap,3,inp,stream,s.reserve//MB,'-m',path,'-n',n,'-t',4,'-c',ctx,'-b',batch,'-ub',batch,'-ngl',0]
    for k in ['ATLAS_STATE','ATLAS_PREFIX','ATLAS_CHAT','NV15_LIGHT']:os.environ.pop(k,None)
    if state:os.environ.update(ATLAS_PREFIX=state,ATLAS_STATE=str(kv))
    if chat:os.environ['ATLAS_CHAT']='1'
    required=need(model,mode,cap,ctx)
    if state:required+=min(512,ctx//8)*MB
    s.space((n+5+(min(512,ctx//8) if state else 0))*MB)
    if shutil.disk_usage(path).free<s.freeFloor:raise RuntimeError('model volume floor')
    data=s.run(args,disk,required,wait,180,0.1,interrupt)
    stderr=data.pop('stderr');stdout=data.pop('stdout')
    if data['reason'] or data['exit'] or not data['exited']:
        if not chat:(home/'atlas-error.log').write_text(stderr[-2200:],encoding='utf8')
        raise RuntimeError(data['reason'] or 'native exit '+str(data['exit'])+' '+next((x for x in stderr.splitlines()[::-1] if x.startswith('NVNM')),''))
    r=json.loads(stdout.strip().splitlines()[-1])
    if not chat and len(r['ids'])!=n:raise ValueError('short output')
    if stream.stat().st_size<8+len(r['ids'])*4:raise ValueError('missing logit stream')
    if state=='save':
        start=time.perf_counter();write(folder/'state.json',[key,sha(kv)])
        r['seal_ms']=(time.perf_counter()-start)*1000
    if mode in 'LM':
        c=r['cache']
        if not (r['restored'] and c['reads']==c['completed'] and c['backend_visits']>=c['binding_count']>0 and max(c['peak_committed_bytes'],c['mapped_peak_bytes'])<=cap*MB):raise ValueError('pool invariant')
    data.update(model=model,pin=pin,binaries=binary(exe.parent),host=HOST,at=utc(),mode=mode,policy=policy,cap=cap,ctx=ctx,n=n,batch=batch,threads=4,depth=3,medium=medium,bus=bus,state=state,validationMs=validated,digest=sha(stream),result=r)
    return data

def equal(a,b):
    return a['digest']==b['digest'] and all(a['result'][k]==b['result'][k] for k in ('ids','prompt_ids')) and (not a['result']['routes'] or not b['result']['routes'] or a['result']['routes']==b['result']['routes'])

@contextlib.contextmanager
def scratch():
    with tempfile.TemporaryDirectory(dir=home,prefix='atlas-') as folder:yield Path(folder)

def trial(group,rep,jobs,task,text,n,ctx=512,batch=32,shuffle=False,wait=6):
    guard()
    seed=4100+rep
    jobs=list(jobs)
    if shuffle:random.Random(seed).shuffle(jobs)
    stamp=digest([HOST,jobs,task,text,n,ctx,batch,rep,group,[(files_for(j[0])[1],files_for(j[0])[0].drive) for j in jobs],binary(out/'standard'),binary(out/'direct'),sha(ROOT/'lab.py')])[:16]
    name=group+'-'+task+'-'+str(rep)+'-'+stamp
    result=dest/(name+'.json')
    if result.exists():return json.loads(result.read_bytes())
    rows=[]
    with scratch() as tmp:
        for job in jobs:
            try:
                model,mode,policy,cap,state=job
                x=run(model,mode,policy,cap,text,n,ctx,tmp,state=state,batch=batch,wait=wait)
                x.update(rep=rep,task=task,seed=seed,order=len(rows),group=group)
                if rows and group!='quality':x['exact']=equal(rows[0],x)
                if x.get('exact') is False:
                    write(dest/('divergent-'+name+'.json'),rows+[x]);raise ValueError('fidelity mismatch')
                rows.append(x)
                print(group,task,rep,mode,policy,state,round(x['result']['decode_tps'],3),x.get('exact','ref'),flush=True)
            except Exception as e:
                fail(name,e,job)
                if rows:write(dest/('partial-'+name+'.json'),rows)
                raise
    write(result,rows)
    return rows
def sparse(pol='decay',cap=256,model='sparse'):
    return (model,'L' if pol=='lru' else 'M',pol,cap,'')
def base(model='dense',state=''):
    return (model,'A','lru',0,state)
def benchmark(reps=5,wait=6):
    for rep in range(reps):
        for task,text in [('hello','Say hello.'),('confirm','A supplier delivered 120 units and 15 were damaged. What fraction was usable? Explain briefly.')]:
            trial('benchmark',rep,[sparse('pipe'),sparse(),sparse('lru')],task,text,8,shuffle=True,wait=wait)
def reuse(reps=5,wait=6):
    for ctx in [512,2048,4096,8192,16384,32768]:
        text=' '.join(['harbor']*(ctx//3))+'\nName the repeated word.'
        for rep in range(reps):
            jobs=[base(),base(state='save'),base(state='restore')]
            if rep%2:jobs=jobs[1:]+jobs[:1]
            trial('reuse',rep,jobs,str(ctx),text,8,ctx,wait=wait)
if __name__=='__main__':
    with exclusive():globals()[sys.argv[1]](int(sys.argv[2]),int(sys.argv[3]))

