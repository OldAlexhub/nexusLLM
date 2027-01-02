import contextlib,ctypes as c,json,time,os,platform
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
k=c.WinDLL('kernel32',use_last_error=True)
k.CreateMutexW.restype=c.c_void_p
@contextlib.contextmanager
def locked(p):
 h=c.c_void_p(k.CreateMutexW(None,False,'Local\\ATLAS-'+p.stem))
 if not h:raise c.WinError(c.get_last_error())
 try:
  if k.WaitForSingleObject(h,500)!=0:raise RuntimeError('supervisor contention')
  try:yield
  finally:
   if not k.ReleaseMutex(h):raise c.WinError(c.get_last_error())
 finally:k.CloseHandle(h)
def publish(p,data):
 # Single writer per unique key. Keep slow allocation and writing outside the critical section.
 t=p.with_suffix('.'+str(os.getpid())+'.tmp')
 t.write_bytes(json.dumps(data).encode())
 with locked(p):os.replace(t,p)
def read(p):
 with locked(p):payload=p.read_bytes()
 return json.loads(payload)
if __name__=='__main__':
 import sys,subprocess as sp,tempfile
 from pathlib import Path
 if len(sys.argv)>1:
  p=Path(sys.argv[1])
  for i in range(1500):publish(p,dict(key=p.stem,time=time.monotonic(),i=i,active=True))
 else:
  with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as d:
   p=Path(d)/'stress.json'
   publish(p,dict(key=p.stem,time=time.monotonic(),i=-1,active=True))
   c1=sp.Popen([sys.executable,__file__,p])
   n=0;last=-1
   while c1.poll() is None:
    x=read(p)
    assert x['key']==p.stem and 0<=time.monotonic()-x['time']<3 and x['i']>=last and x['active']
    last=x['i'];n+=1
   assert c1.returncode==0 and read(p)['i']==1499 and n>0
   print('PASS concurrent writes 1500, reads',n)


