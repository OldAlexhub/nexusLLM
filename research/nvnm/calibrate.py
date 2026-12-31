from safety import *
import gzip,struct,random,platform
exe=home/'calibrate.exe'
def inventory():
    info=json.loads(sp.check_output(['powershell.exe','-NoProfile','-NonInteractive','-File',str(here/'inventory.ps1'),str(home)],encoding='utf8'))
    info.update(at=utc(),revision=sp.check_output(['git','rev-parse','HEAD'],text=True).strip(),platform=platform.machine(),
        load=snap(),cpuBusy=ps.cpu_percent(.5),models=[dict(name=f.name,size=f.stat().st_size) for f in Path('.nxllm-dev/models').rglob('*.gguf') if f.is_file()],
        binaries=[p.name for p in Path('.nxllm-dev/build/engine-msvc/bin').glob('*.exe')],
        isa=json.loads(sp.check_output([exe,'isa'])) if exe.exists() else None)
    if not info.get('disk'):raise RuntimeError('cannot identify device')
    write(home/'inventory.json',info);return info
def trace():
    f=next(Path('benchmarks/fixtures/olmoe-e2v3/heldout').glob('ho-chat-feedback.*.nxtr.gz'))
    b=gzip.decompress(f.read_bytes())
    magic,v,l,e,k,flags,n,w=struct.unpack_from('<4s7I',b)
    if (magic,v)!=(b'NXTR',3) or (len(b)-32)%(8+2*w):raise ValueError("trace")
    rows=[]
    for offset in range(32,len(b),8+2*w):
        token,layer,phase,kind=struct.unpack_from('<IHBB',b,offset)
        if not kind and phase==1:
            ids=struct.unpack_from('<'+'H'*k,b,offset+8)
            if max(ids)>=e:raise ValueError("trace id")
            rows.append([token,layer,*ids])
    if not rows:raise ValueError("no decode events")
    return sorted(rows)
def fixture():
    path=home/'fixture.bin'
    page=bytes((i*17+(i>>8)*31+7)&255 for i in range(65536))*16
    if not path.exists():
        space(128*MB)
        ready(192*MB,150)
        with path.open('xb') as f:
            for i in range(128):
                if stop.exists():raise RuntimeError('manual stop')
                f.write(page)
            f.flush();os.fsync(f.fileno())
    if path.stat().st_size!=128*MB:raise ValueError('partial fixture, choose a fresh research root')
    return path
def plan(trials,part):
    todo=[]
    for rep in range(trials):
        jobs=[]
        if part in ('all','memory'):
            for size in (256*1024,64*MB):
                for t in (1,2,4,8):
                    if t>ps.cpu_count():continue
                    for op in ('read','write','copy','random'):jobs.append(['ram',size,t,op])
        if part in ('all','storage'):
            for b in (4096,16384,65536,262144,MB,4*MB,16*MB,64*MB):
                for q in ([1,2,4,8,16,32] if b in (4096,65536,MB) else [1,4]):
                    if q*b>96*MB:continue
                    for pattern in (['random','sequential'] if q==1 else ['random']):
                        jobs.append(['io','fixture.bin','direct',b,q,pattern,min(2048,max(q*4,64*MB//b))])
                for mode in ('buffer','map'):
                    for pat in ('sequential','random'):jobs.append(['io','fixture.bin',mode,b,1,pat,min(2048,max(4,64*MB//b))])
            for pat in ('sequential','hot','kv'):jobs.append(['io','fixture.bin','direct',MB,4,pat,1024])
            for policy in ('static','lru','lfu','segmented','cost','layer','adaptive'):
                for cap in (8,32,64):jobs.append(['replay','fixture.bin','trace.txt',cap,2,policy])
        random.Random(239+rep).shuffle(jobs)
        todo.extend((rep,x) for x in jobs)
    return todo
def calibrate(info,out,trials,part,wait,dry=False,duration=900):
    jobs=plan(trials,part)
    if dry:return print(json.dumps(dict(commands=jobs,fixtureMiB=128,maxBuffersMiB=128)))
    start=time.monotonic()
    rows=trace()
    # Compress 16x64 IDs to 128 fixture blocks. Full IDs are retained in the offline simulator.
    (home/'trace.txt').write_text(' '.join(str((layer*64+i)%128) for _,layer,*ids in rows[:32] for i in ids))
    path=fixture()
    hi=ct.c_ulong()
    allocated=ct.windll.kernel32.GetCompressedFileSizeW(str(path),ct.byref(hi))+(hi.value<<32)
    jobs.insert(0,(0,['test','fixture.bin']))
    for rep,job in jobs:
        if stop.exists() or time.monotonic()-start>=duration:break
        file=out/('cal-'+str(rep)+'-'+'-'.join(map(str,job))+'.json')
        if file.exists() and json.loads(file.read_text()).get('result'):continue
        row=dict(when=utc(),host=info['host'],allocated=allocated,trial=rep,job=job)
        try:
            data=run([exe,*job],info['disk']['Number'],180*MB,wait,45,interval=.08)
            if data['exit'] or data['reason']:raise RuntimeError(data['reason'] or data['stderr'][-300:])
            row['result']=json.loads(data.pop('stdout'));data.pop('stderr')
            row['observation']=data
        except Exception as ex:
            row['error']=str(ex);print(job,ex,flush=True)
            write(out/('failed-'+str(time.time_ns())+'.json'),row)
            if job[0]=='test' or 'reserve' in str(ex) or 'stop' in str(ex):raise
            if len(list(out.glob('failed-*.json')))>=3:raise
            continue
        write(file,row)
    print('completed',len(list(out.glob('cal-*.json'))),flush=True)
if __name__=='__main__':
    d=home/'phase1';d.mkdir(exist_ok=True)
    info=inventory()
    calibrate(info,d,5,'all',240)
