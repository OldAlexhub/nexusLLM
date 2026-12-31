from inference import *
import argparse,msvcrt
from calibrate import inventory,calibrate,plan
from contextlib import contextmanager
from build import build

@contextmanager
def exclusive():
    with (home/'campaign.lock').open('a+b') as lock:
        lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        try:yield
        finally:lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1)

def schedule(a):
    names=list(models) if a.model=='both' else [a.model]
    tasks=[]
    default={'baseline':'A','paging':'B','stream':'C','managed':'D','async':'E','hybrid':'F'}
    for i in range(a.trials):
        for m in names:
            modes=a.modes or default.get(a.action,'ABCDEF')
            if a.action in ('quality','extended'):modes=''
            jobs=[job(m,x,a.tokens,a.cache) for x in modes if x!='C' or m=='sparse']
            if i==0 and 'A' in modes and m=='sparse':
                jobs.append(job(m,'A',a.tokens,policy='router',group='reference'))
            random.Random(729+i).shuffle(jobs)
            if i==0:jobs.sort(key=lambda j:j['mode']!=('A' if m=='dense' else 'C'))
            tasks.extend((i,j) for j in jobs)
    for m in names:
        if a.action in ('all','extended'):
            for policy in ('lru','repack'):
                for t in (1,2,4):
                    tasks.append((0,job(m,'A',policy=policy,threads=t,batch=64,ctx=512,group='tune')))
            for cap in (64,128,192,208,256,512,1024):
                tasks.append((0,job(m,'E',cap=cap,batch=(1 if cap==64 else 4) if m=='sparse' and cap<256 else 32,group='sweep')))
            modes='ACDEF' if m=='sparse' else 'ABDEF'
            for x in modes:
                tasks.append((0,job(m,x,32,ctx=2048,task='extended',group='longer')))
            if m=='sparse':
                for dep,pol in ((0,'lru'),(2,'lru'),(2,'lfu'),(4,'lru')):
                    tasks.append((0,job(m,'C',cap=512,ctx=4096,depth=dep,policy=pol,group='legacy')))
            else:
                for x in 'AE':
                    tasks.append((0,job(m,x,128,ctx=512,group='sustained')))
                    tasks.append((0,job(m,x,8,ctx=4096,task='long',group='context')))
                tasks.extend((k,job(m,'D',sample=False,group='control')) for k in range(5))
                tasks.append((0,job(m,'D',128,group='cancel')))
                tasks.append((0,job(m,'A',group='recovery')))
        if a.action in ('all','quality'):
            for case in cases:
                tasks.append((0,job(m,'A' if m=='dense' else 'E',16,ctx=512,task=case['id'],group='quality')))
    if a.action=='retry':
        # Retry only missing predeclared cells. Maintain the same IDs and log every refusal.
        a.action='all'
        try:
            tasks=schedule(a)
        finally:a.action='retry'
        priority=['cancel','recovery','primary','quality','tune','sweep','longer','legacy','control','sustained','context']
        tasks=[(i,j) for i,j in tasks if j['group'] in priority and need(j)<2*GB]
        tasks.sort(key=lambda pair:priority.index(pair[1]['group']))
    return tasks

def key(j):
    return '-'.join(str(j[k]) for k in ('model','n','threads','ctx','batch','task'))
def signatures(assets):
    parts=[p for p in here.rglob('*') if p.name in ('safety.py','inference.py','cases.json','build.cmd') or p.suffix in ('.cpp','.hpp')]
    return dict(source={str(p.relative_to(here)):sha(p) for p in parts},
      engine='171527522610996f5f0acf12334e185156ca8f44',compiler='MSVC /O2 /MD /DNDEBUG x64 C++17',
      runtime={m:{p.name:sha(p) for p in [exe,*exe.parent.glob('*.dll')]} for m,(_,exe) in assets.items()},
      weights={m:dict(bytes=path.stat().st_size,sha256=models[m][1]) for m,(path,_) in assets.items()},
      reserve=reserve,commitCeiling=threshold,diskFloor=freeFloor,budget=budget,sampling='greedy')
def save_comparison(row,ref,path,reference):
    r=row['result'];rr=ref['result']
    if rr['prompt_ids']!=r['prompt_ids']:raise RuntimeError('incompatible prompt ids')
    result=compare(reference,path,len(r['ids']))
    result.update(reference=ref['id'],mode=ref['config']['mode'],
        routes=(rr['routes']==r['routes']) if rr['routes'] and r['routes'] else None)
    row['verification']=result
def assess(r,j):
    item=next(x for x in cases if x['id']==j['task'])
    answer=re.split(r'<\|[^|]+\|>|</s>',r['text'])[0].strip()
    norm=lambda s:re.sub(r'\s+','',s.strip().rstrip('.')).casefold()
    return dict(answer=answer,expected=item['expected'],category=item['category'],correct=norm(answer)==norm(item['expected']))
def execute(a,info,out,work):
    started=time.monotonic();status=home/'status.json'
    assets={m:setup(m) for m in sorted({j['model'] for i,j in work})}
    sig=signatures(assets);sig.update(host=info['host'],revision=info['revision'])
    tag=hashlib.sha256(json.dumps(sig,sort_keys=True).encode()).hexdigest()[:16]
    write(out/('manifest-'+tag+'.json'),sig)
    session=dict(state='running',host=info['host'],total=len(work),manifest=tag,started=utc())
    failures=0
    for index,(trial,j) in enumerate(work):
        if stop.exists() or time.monotonic()-started>=a.duration:break
        taskid=hashlib.sha256(json.dumps([j,trial,tag]).encode()).hexdigest()[:18]
        dest=out/('run-'+taskid+'.json')
        if dest.exists():continue
        session.update(step=index+1,config=j,current=None)
        while (home/'PAUSE').exists() and not stop.exists() and time.monotonic()-started<a.duration:
            write(status,dict(session,state='paused',updated=utc()));time.sleep(.5)
        if stop.exists() or time.monotonic()-started>=a.duration:break
        write(status,dict(session,updated=utc()))
        row=dict(id=taskid,manifest=tag,when=utc(),host=info['host'],config=j,trial=trial,before=snap())
        path=out/('trial-'+taskid+'.nxlg')
        def refresh(sample):
            if time.monotonic()-refresh.last>.45:
                refresh.last=time.monotonic();write(status,dict(session,current=sample,updated=utc()))
        refresh.last=0
        try:
            if path.exists():path.rename(out/('interrupted-'+str(time.time_ns())+'.nxlg'))
            wait=min(a.wait,max(0,a.duration-(time.monotonic()-started)))
            if need(j)>2*GB:wait=min(1,wait)
            data=worker(j,assets[j['model']],info['disk']['Number'],wait,a.timeout,path,refresh)
            row.update(data)
            if data.get('result'):
                ref=out/('ref-'+key(j)+'-'+tag)
                if j['group']=='quality':row['assessment']=assess(data['result'],j)
                elif ref.with_suffix('.json').exists():
                    f=ref.with_suffix('.nxlg')
                    rr=json.loads(ref.with_suffix('.json').read_bytes())
                    if sha(f)!=rr['digest']:raise ValueError('reference corruption')
                    save_comparison(row,rr,path,f)
                # Keep one independent full output per workload. Prefer upstream if available later.
                if j['group']!='quality' and (not ref.with_suffix('.json').exists() or (j['mode']=='A' and j['policy']!='repack' and
                   (rr['config']['mode']!='A' or j['policy']=='router'))):
                    path.replace(ref.with_suffix('.nxlg'));write(ref.with_suffix('.json'),row)
                failures=0
            elif data['reason']=='test interruption':
                if not data['exited']:raise ValueError('orphan')
            elif data['reason'].startswith('worker exit'):failures+=1
        except (ValueError,RuntimeError,OSError) as ex:
            row['reason']=str(ex).replace(str(home),'LAB')
            if not row['reason'].startswith(('physical reserve','commit ceiling','busy CPU','manual stop')):failures+=1
        finally:
            if path.exists():path.unlink()
        success='result' in row and not row.get('reason')
        write(dest if success or row.get('reason')=='test interruption' else out/('failed-'+str(time.time_ns())+'.json'),row)
        session['last']=dict(id=taskid,config=j,reason=row.get('reason'),tps=row.get('result',{}).get('decode_tps'))
        print(index+1,j['model'],j['mode'],j['group'],row.get('reason') or round(row['result']['decode_tps'],3),flush=True)
        if failures>=3:raise RuntimeError('three worker or storage failures')
    write(status,dict(session,state='stopped' if stop.exists() else 'idle',updated=utc(),current=None))
def main():
    p=argparse.ArgumentParser()
    p.add_argument('action',choices='retry studio inspect build calibrate memory storage baseline paging stream managed async hybrid benchmark extended quality verify report all'.split())
    p.add_argument('--model',choices=['dense','sparse','both'],default='both')
    p.add_argument('--modes',type=str);p.add_argument('--cache',type=int)
    p.add_argument('--tokens',type=int,default=8);p.add_argument('--trials',type=int,default=5)
    p.add_argument('--wait',type=int,default=25);p.add_argument('--timeout',type=int,default=180)
    p.add_argument('--duration',type=int,default=1800);p.add_argument('--dry-run',action='store_true')
    p.add_argument('--folder',default='phase1');p.add_argument('--stage',type=Path,action='append',default=[])
    a=p.parse_args()
    if a.action=='studio':
        a.folder='studio-'+str(time.time_ns());a.model='dense';a.modes='ADE';a.trials=1;a.tokens=32
        a.wait=15;a.duration=240;a.timeout=60
    if not re.fullmatch('[A-Za-z0-9_-]{1,50}',a.folder) or not 1<=a.trials<=30 or not 1<=a.timeout<=1800 or not 1<=a.duration<=14400:raise ValueError('invalid parameters')
    out=home/a.folder
    cal=a.action in ('calibrate','memory','storage','all')
    part=a.action if a.action in ('memory','storage') else 'all'
    work=[] if a.action in ('inspect','calibrate','memory','storage','build','report','verify') else schedule(a)
    if a.dry_run:return print(json.dumps(dict(jobs=[dict(trial=k,**j,needMiB=need(j)//MB) for k,j in work],reserve=reserve,budget=budget,calibration=plan(a.trials,part) if cal else [])))
    with exclusive():
        out.mkdir(exist_ok=True)
        if a.action in ('report','verify'):
            import report
            return report.generate(out,a.action=='verify')
        if a.action=='build':
            build('calibrate');build('infer');return
        if stop.exists():raise RuntimeError('STOP present')
        info=inventory()
        if a.action=='inspect':return print(json.dumps(info,indent=2))
        if info['bus']!='NVMe':raise ValueError('select a dedicated NVMe research root')
        for f in a.stage:stage(f)
        if cal:calibrate(info,out,a.trials,part,a.wait,duration=a.duration)
        if work:execute(a,info,out,work)
        if a.action in ('all','studio','retry'):
            import report
            report.generate(out,False)
if __name__=='__main__':main()
