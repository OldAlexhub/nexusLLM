"""Guarded process controller. Fresh process per question except for D."""
import platform
if platform.node().upper()!='SERVER-OAH':raise SystemExit('wrong host')
import os,sys,json,time,random,subprocess as sp,hashlib,tempfile,threading,shutil,statistics
from pathlib import Path
here=Path(__file__).resolve().parent
root=here.parents[2]
os.chdir(root)
work=Path(os.environ['BPM_RESOURCES'])
home=work/'lab'
os.environ.update(NVNM_ROOT=str(home),NVNM_STORAGE_MIB='28672',ATLAS_CHAT='1')
for k in ('ATLAS_STATE','ATLAS_PREFIX','NV15_LIGHT','ATLAS_SESSION','GGML_BACKEND_PATH'):os.environ.pop(k,None)
sys.path.insert(0,str(work/'source/research/atlas'))
import lab
from lab import s,exclusive
ps=s.ps
model=work/'model.gguf'
pin='0d003f6662faee786ed5da3e31b29c978de5ae5d275c8794c606a7f3c01aa8f5'
tiny='olmoe' in sys.argv
family='sparse' if tiny else 'qmoe'
if tiny:
    name,pin=lab.orig.models['sparse']
    model=Path('C:/models')/name
raw=here/'raw'
raw.mkdir(exist_ok=True)
limit=1024**4
ledger=here/'io.jsonl'
def log(**kw):
    with ledger.open('a') as f:f.write(json.dumps(dict(at=s.utc(),**kw))+'\n')
def used():
    return sum(x.get('traffic',0) for x in map(json.loads,ledger.read_text().splitlines())) if ledger.exists() else 0
large_need=0
expected=4211730432 if tiny else 18550716416
def guard(mode,cap):
    lab.guard()
    need=large_need or lab.need(family,mode,cap,512)
    snap=s.snap()
    why=s.reason(snap,need)
    if why:
        log(rejected=mode,cap=cap,reason=why,required=need,snapshot=snap)
        raise RuntimeError(why)
    s.ready(need,30)
    s.space((0 if large_need else model.stat().st_size)+256*s.MB)
def preflight():
    env=json.loads((here/'environment.json').read_bytes())
    if env['host']!='SERVER-OAH' or env['media']!='SSD' or env['health']!='Healthy' or env['disk']['Number']!=0:raise RuntimeError('inventory')
    sp.run([home/'isa.exe'],check=True)
    build=json.loads((here/'build.json').read_bytes())
    for name,digest in build['binaries'].items():
        if s.sha(home/'direct'/name)!=digest:raise ValueError(name)
    if not s.dev(0):raise RuntimeError('no disk counters')
    if model.stat().st_size!=(4213512672 if tiny else 18556685824):raise RuntimeError('incomplete model')
    stat=model.stat()
    receipt=home/(family+'-verified.json')
    key=[pin,stat.st_size,stat.st_mtime_ns,stat.st_ino]
    if not receipt.exists() or json.loads(receipt.read_bytes())!=key:
        if s.sha(model)!=pin:raise ValueError('model checksum')
        s.write(receipt,key)
    log(verified=key,revision=build['revision'],snapshot=s.snap())
def prompt(t):return lab.prompt(family,t).encode()
def run(tag,items,policy='decay',cap=256,batch=8,session=False,worker=None,mode='M',method=None,remember=False,reuse=False,until=0,tokens=12,pace=0):
    from monitor import check
    check(tag,True)
    guard(mode,cap)
    if mode in 'AB':
        if session or cap:raise ValueError('stock mode')
        for f,h in json.loads((here/'stock.json').read_bytes()).items():
            if s.sha(home/'standard'/f)!=h:raise ValueError(f)
    rem=limit-used()
    if rem<40*10**9:raise RuntimeError('insufficient remaining screening budget')
    path=raw/(tag+'.json')
    while path.exists():path=path.with_name(path.stem+'-retry.json')
    exe=home/('standard' if mode in 'AB' else 'direct')/((worker or ('session' if session else 'driver'))+'.exe')
    if worker in ('probe','paced','checker','swapcpu','advanced','wave','extended'):
        exe=here/{'extended':'extended/extended.exe','wave':'wave/wave.exe','advanced':'advanced/advanced.exe','probe':'instrument/probe.exe','paced':'paced/paced.exe','checker':'checker/checker.exe','swapcpu':'swapcpu/driver.exe'}[worker]
        for name,digest in json.loads((here/(worker+'.json')).read_bytes()).items():
            if s.sha((exe.parent if name.endswith(('.dll','.exe')) else here/'native')/name)!=digest:raise ValueError(name)
    matched_roles=('stockplainOFF','stockplainON','stockhookOFF','stockhookON','boundhookON','boundhookOFF','live')
    env=dict(os.environ)
    if worker in matched_roles:
        exe=here/worker/('live.exe' if worker=='live' else 'driver.exe')
        for name,digest in json.loads((here/(worker+'.json')).read_bytes()).items():
            if s.sha((exe.parent if name.endswith(('.dll','.exe')) else here/'native')/name)!=digest:raise ValueError(name)
        if worker=='live':
            state=here/'live-training.json'
            if s.sha(state)!='472d83ed6720e618164ee5632fe0461c818cb045c36f46cb466996fa0cf5e100':raise ValueError('training fingerprint')
            env.update(BPM_STATE=str(state),BPM_ARM=tag.split('-')[-1])
    if session:env['ATLAS_SESSION']='1'
    for key in ['ATLAS_POLICY','ATLAS_HISTORY','ATLAS_AUTO','ATLAS_REUSE']:env.pop(key,None)
    if method:
        if s.sha(exe)!=json.loads((here/'adaptive.json').read_bytes())['sha256']:raise ValueError('adaptive hash')
        env.update(ATLAS_POLICY=method,ATLAS_AUTO='1')
        if remember:
            key=hashlib.sha256(json.dumps([pin,s.sha(exe),method,mode,cap,batch,512,4,'chatml-empty-think',2]).encode()).hexdigest()
            env['ATLAS_HISTORY']=str(home/(key+'.stats'))
        if reuse:env['ATLAS_REUSE']='1'
    with tempfile.TemporaryDirectory(dir=home) as tmp:
        inp=Path(tmp)/'input'
        inp.write_bytes(prompt(items[0][1]))
        stream=Path(tmp)/'output'
        args=[exe,mode,policy,cap,3,inp,stream,s.reserve//s.MB,'-m',model,'-n',tokens,'-t',int(os.getenv('VEL_THREADS','4')),'-c',512,'-b',batch,'-ub',batch,'-ngl',0]
        before=s.snap()
        d=s.dev(0)
        start=time.perf_counter()
        proc=ps.Popen(list(map(str,args)),cwd=home,creationflags=sp.CREATE_NO_WINDOW|sp.BELOW_NORMAL_PRIORITY_CLASS,stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.PIPE,env=env)
        samples=[];events=[];errors=[];signals=[];reason=None;faults=[]
        def drain():
            for line in proc.stderr:
                if line.startswith(b'VEL_'):signals.append([time.perf_counter()-start,*line.decode().split()])
                else:errors.append(line.decode('utf8','replace'))
        def exchange():
            for i,item in enumerate(items):
                if i and pace:
                    time.sleep(max(0,min(i*pace,until)-(time.perf_counter()-start)))
                if until and i and time.perf_counter()-start>=until:
                    del items[i:]
                    break
                if i:
                    data=prompt(item[1])
                    proc.stdin.write(str(len(data)).encode()+b'\n'+data)
                    proc.stdin.flush()
                line=proc.stdout.readline()
                if not line:break
                r=json.loads(line)
                if session:
                    log(checkpoint=tag,frame=i,atSec=time.perf_counter()-start,ws=r['end']['ws'],private=r['end']['private'],ids=r['ids'])
                events.append(dict(at=time.perf_counter()-start,result=r,device=s.dev(0)))
                if worker in ('wave','extended'):
                    from durable import frame
                    if frame(sys.modules[__name__],tag,i,stream,r,events[-1]['at'],start,until,events[-1]['device']):
                        del items[i+1:]
                        break
            if session and proc.poll() is None:
                proc.stdin.write(b'0\n');proc.stdin.flush()
        def talk():
            try:exchange()
            except Exception as ex:faults.append(str(ex))
        threads=[threading.Thread(target=f,daemon=True) for f in (drain,talk)]
        try:
            for t in threads:t.start()
            while proc.poll() is None:
                try:check(tag)
                except Exception as e:reason=str(e);break
                snap=s.snap()
                elapsed=time.perf_counter()-start
                io=s.dev(0)
                reason=s.reason(snap)
                if (home/'PAUSE').exists():reason='pause'
                if not io or not d:reason='missing counters'
                elif sum(io[k]-d[k] for k in ('read_bytes','write_bytes'))>rem-2**30:reason='IO ceiling'
                if elapsed>(780 if large_need else 180)*len(items) or (until and elapsed>until+180):reason='timeout'
                if faults:reason='transport '+faults[0]
                if elapsed-(events[-1]['at'] if events else 0)> (780 if large_need else 180):reason='frame timeout'
                if reason:break
                try:
                    m=proc.memory_info();cpu=proc.cpu_times();i=proc.io_counters()
                    snap.update(ws=m.rss,private=m.private,peakWS=m.peak_wset,peakPrivate=m.peak_pagefile,faults=m.num_page_faults,cpuSec=cpu.user+cpu.system,logicalRead=i.read_bytes,logicalWrite=i.write_bytes)
                    if len(samples)%10==0:snap.update(pageFileUsed=ps.swap_memory().used)
                except (ps.NoSuchProcess,ps.AccessDenied):pass
                snap.update(sec=elapsed,device=io,cpu=ps.cpu_percent())
                samples.append(snap)
                try:proc.wait(timeout=.1)
                except ps.TimeoutExpired:pass
        finally:
            if proc.poll() is None:proc.kill()
            proc.wait()
            for t in threads:t.join(3)
            duration=time.perf_counter()-start
            end=s.dev(0)
            delta={k:end[k]-v for k,v in d.items() if k in end}
            log(tag=tag,reason=reason,exit=proc.returncode,traffic=sum(delta.get(k,limit) for k in ('read_bytes','write_bytes')))
            record=dict(signals=signals,threads=int(os.getenv('VEL_THREADS','4')),runtime=worker,pace=pace,worker=exe.name,exeSha=s.sha(exe),tokens=tokens,method=method,remember=remember,reuse=reuse,mode=mode,tag=tag,host=platform.node(),at=s.utc(),pin=pin,policy=policy,cap=cap,batch=batch,session=session,device=delta,initial=d,before=before,after=s.snap(),duration=duration,exit=proc.returncode,reason=reason,stderr=errors,samples=samples,events=events)
            s.write(path,record)
        if reason or proc.returncode or len(events)!=len(items):raise RuntimeError((reason,proc.returncode,errors[-3:]))
        for i,((label,_,target),ev) in enumerate(zip(items,events)):
            r=ev['result'];c=r['cache']
            if mode in ('M','L') and not (r.get('restored',r.get('contextReleased')) and c['reads']==c['completed'] and c['backend_visits']>=c['binding_count']>0 and max(c['peak_committed_bytes'],c['mapped_peak_bytes'])<=cap*s.MB and r['weight_bytes']==expected):raise ValueError('pool invariant')
            file=Path(str(stream)+('.'+str(i) if session else ''))
            if file.stat().st_size<8+len(r['ids'])*4:raise ValueError('logits')
            if tag.startswith(('numeric-','kernel-')):
                shutil.copyfile(file,here/(tag+'.nxlg'))
            ans=r['text'].split('<|endoftext|>')[0].split('<|im_end|>')[0].strip()
            ev.update(task=label,expected=target,correct=ans.casefold()==target.casefold(),digest=s.sha(file))
        s.write(path,record)
        print(tag,duration,delta['read_bytes'],sum(e['correct'] for e in events),flush=True)
        return record
panel=json.loads((here.parent/'experiments/panel.json').read_bytes())
random.Random(4129).shuffle(panel)










