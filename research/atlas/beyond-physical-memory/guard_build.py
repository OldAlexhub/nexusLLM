from pathlib import Path
import platform,sys,subprocess as sp,time,json,os
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from bench import s,ps,lab
def event(text):
 with (base/'build-events.txt').open('a') as f:print(s.utc(),text,file=f)
def check():
 lab.guard()
 x=s.snap()
 if platform.node().upper()!='SERVER-OAH' or s.reason(x,2*2**30) or x['diskFree']<96*2**30 or x['available']<9*2**30:raise RuntimeError('build pause')
for name in ['build_matched.py','compile_live.py']:
 check();event('Start single-job below normal '+name)
 with (base/(name+'.log')).open('w') as f:
  proc=ps.Popen([sys.executable,'-X','utf8',base/name],cwd=base,stdout=f,stderr=sp.STDOUT,creationflags=sp.CREATE_NO_WINDOW|sp.BELOW_NORMAL_PRIORITY_CLASS)
  try:
   while proc.poll() is None:
    check()
    try:proc.wait(1)
    except ps.TimeoutExpired:pass
  finally:
   if proc.poll() is None:
    for child in proc.children(recursive=True):
     try:child.kill()
     except ps.NoSuchProcess:pass
    proc.kill();proc.wait()
  event('Exit '+str(proc.returncode)+' '+name)
  if proc.returncode:raise RuntimeError(name)

