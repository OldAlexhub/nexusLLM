"""Sampling and fail-closed Windows process controller. No settings are changed."""
import os,psutil as ps,ctypes as ct,shutil,time,subprocess as sp,hashlib,json,sys
from pathlib import Path
from datetime import datetime,timezone
MB=2**20
GB=1024*MB
home=Path(os.environ.get('NVNM_ROOT',Path(os.environ['LOCALAPPDATA'])/'NexusResearch'/'nvnm')).resolve()
here=Path(__file__).resolve().parent
home.mkdir(parents=True,exist_ok=True)
reserve=max(6144,int(os.getenv('NVNM_RESERVE_MIB','6144')))*MB
threshold=min(.90,float(os.getenv('NVNM_COMMIT','.89')))
freeFloor=max(20,int(os.getenv('NVNM_DISK_GIB','32')))*GB
budget=int(os.getenv('NVNM_STORAGE_MIB','8192'))*MB
stop=home/'STOP'
class PI(ct.Structure):
    _fields_=[('cb',ct.c_ulong)]+[(x,ct.c_size_t) for x in 'commit limit peak physical avail cache kernel paged nonpaged page'.split()]+[(x,ct.c_ulong) for x in 'handles processes threads'.split()]
def utc():return datetime.now(timezone.utc).isoformat()
def snap():
    p=PI();p.cb=ct.sizeof(p)
    if not ct.windll.psapi.GetPerformanceInfo(ct.byref(p),p.cb):raise OSError("GetPerformanceInfo failed")
    return dict(available=p.avail*p.page,physical=p.physical*p.page,commit=p.commit*p.page,limit=p.limit*p.page,cache=p.cache*p.page,processes=p.processes,diskFree=shutil.disk_usage(home).free)
def space(size=0):
    used=sum(f.stat().st_size for f in home.rglob('*') if f.is_file())
    if used+size>budget or shutil.disk_usage(home).free-size<freeFloor:raise RuntimeError('research storage limit')
def reason(s,need=0):
    if stop.exists():return 'manual stop'
    if s['diskFree']<freeFloor:return 'disk floor'
    if s['available']<reserve+need:return 'physical reserve'
    if s['commit']+need>threshold*s['limit']:return 'commit ceiling'
def ready(need,seconds):
    start=time.monotonic()
    while True:
        s=snap();r=reason(s,need)
        if not r and ps.cpu_percent(.15)>70:r='busy CPU'
        if not r:return s
        if stop.exists() or time.monotonic()-start>=seconds:raise RuntimeError(f'{r}, available {s["available"]//MB} MiB, need {need//MB} MiB plus reserve')
        time.sleep(1)
def sha(file):
    with open(file,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def write(path,obj):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=True,allow_nan=False),encoding='utf8');os.replace(tmp,path)
def stage(source,wait=180):
    source=source.resolve(strict=True)
    if source.suffix.lower()!='.gguf' or not source.is_file():raise ValueError("local GGUF required")
    size=source.stat().st_size
    with source.open('rb') as f:
        if f.read(8)!=b'GGUF\x03\0\0\0':raise ValueError('expected GGUF v3')
    dest=home/'models'/source.name
    if dest.exists():
        if sha(dest)!=sha(source):raise ValueError('different file already staged')
        return dest
    space(size);dest.parent.mkdir(exist_ok=True)
    tmp=dest.with_suffix('.partial')
    digest=hashlib.sha256()
    start=time.monotonic()
    with source.open('rb') as f,tmp.open('xb') as out:
        while True:
            if reason(snap(),8*MB):
                ready(8*MB,max(0,wait-(time.monotonic()-start)))
            b=f.read(4*MB)
            if not b:break
            digest.update(b);out.write(b)
        out.flush();os.fsync(out.fileno())
    if tmp.stat().st_size!=size or sha(tmp)!=digest.hexdigest():raise IOError("stage mismatch")
    tmp.rename(dest);print('Verified',source.name,size,digest.hexdigest(),flush=True)
    return dest
def dev(disk):
    c=ps.disk_io_counters(perdisk=True,nowrap=False).get('PhysicalDrive'+str(disk))
    return {k:getattr(c,k) for k in ('read_bytes','write_bytes','read_count','write_count','read_time','write_time')} if c else {}
def run(args,disk,need,wait=45,timeout=150,interval=.10,interrupt=0,progress=None):
    space(32*MB)
    before=ready(need,wait)
    d=dev(disk);samples=[];why=None;pressure=0;beat=[];peak={};clock=time.monotonic
    start=clock();last=start
    proc=ps.Popen([str(x) for x in args],cwd=home,stdout=sp.PIPE,stderr=sp.PIPE,creationflags=sp.CREATE_NO_WINDOW)
    # Read progress events without blocking the independent safety monitor.
    import threading
    buffers=[];events=[];errors=[]
    def drain():
        for line in iter(proc.stderr.readline,b''):
            if line.startswith(b'NVNM_STEP '):
                try:events.append(json.loads(line[10:]))
                except ValueError:pass
            else:errors.append(line)
    def collect():
        t=threading.Thread(target=drain,daemon=True);t.start()
        buffers.append(proc.stdout.read());proc.wait();t.join();buffers.append(b''.join(errors))
        proc.stdout.close();proc.stderr.close()
    io=threading.Thread(target=collect,daemon=True);io.start()
    try:
        while io.is_alive():
            now=clock();s=snap();r=reason(s)
            pressure=pressure+1 if r else 0
            if stop.exists() or pressure>=3 or s['available']<reserve-512*MB or s['commit']>.93*s['limit']:why=r or 'emergency'
            elif now-start>timeout:why='timeout'
            elif interrupt and now-start>=interrupt:why='test interruption'
            if why:break
            if interval:
                try:
                    m=proc.memory_info();cpu=proc.cpu_times();i=proc.io_counters()
                    s.update(ws=m.rss,private=m.private,peakWS=m.peak_wset,peakPrivate=m.peak_pagefile,faults=m.num_page_faults,
                         cpuSec=cpu.user+cpu.system,logicalRead=i.read_bytes,logicalWrite=i.write_bytes)
                    if len(samples)%10==0:s.update(privateWS=proc.memory_full_info().uss,pageFileUsed=ps.swap_memory().used)
                except (ps.NoSuchProcess,ps.AccessDenied):pass
                s.update(ms=round((now-start)*1000,2),cpu=ps.cpu_percent())
                if progress:
                    if events:s['step']=events[-1]
                    counters=dev(disk)
                    s.update({k:counters[k]-d[k] for k in ('read_bytes','write_bytes') if k in d and k in counters})
                    progress(s)
                samples.append(s)
            if last!=start:beat.append(max(0,(now-last-(interval or .25))*1000))
            last=now
            io.join(interval or .25)
    finally:
        if io.is_alive() and proc.poll() is None:proc.kill()
        io.join(10)
        if io.is_alive():raise RuntimeError('worker failed to exit')
    duration=clock()-start
    after=snap();d2=dev(disk)
    stdout,stderr=(b.decode('utf8','replace') for b in buffers)
    return dict(exit=proc.returncode,reason=why,duration=duration,before=before,after=after,
        device={k:d2[k]-v for k,v in d.items() if k in d2 and d2[k]>=v},samples=samples,
        jitterMs=beat,stdout=stdout,stderr=stderr,exited=not ps.pid_exists(proc.pid))
if __name__=='__main__':
    for name in sys.argv[1:]:stage(Path(name),500)
