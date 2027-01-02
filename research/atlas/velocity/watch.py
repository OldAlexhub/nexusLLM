"""Local child supervisor. No service or global controls."""
import sys,time,os,platform,json,subprocess as sp,uuid
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from handoff import publish
from monitor import check,here,s,ps,state,G
def valid(signal,key,now):
 return signal.get('key')==key and signal.get('active') is True and 0<=now-signal.get('time',-100)<3
def supervise():
 if platform.node().upper()!='SERVER-OAH':raise RuntimeError('wrong host')
 key=uuid.uuid4().hex
 signal=here/('watch-'+key+'.json')
 env=dict(os.environ,BPM_KEY=key)
 proc=None
 reason='normal'
 try:
  from telemetry import Context
  import threading
  halt=threading.Event()
  def sample_windows():
   try:
    pdh=Context()
    while not halt.is_set():
     started=time.monotonic()
     metrics=pdh.sample()
     with (here/'windows.jsonl').open('a') as f:print(json.dumps(dict(utc=s.utc(),key=key,elapsed=time.monotonic()-started,device=s.dev(0),metrics=metrics)),file=f)
     halt.wait(5)
   except Exception as error:
    with (here/'watch.log').open('a') as f:print(s.utc(),key,'optional PDH failure',str(error),file=f)
  thread=threading.Thread(target=sample_windows,daemon=True)
  thread.start()
  check('watch-start',True)
  pulse=time.monotonic()
  while True:
   check('watch')
   d=s.dev(0);snap=s.snap();a=json.loads(state.read_bytes())['origin']
   if not d:raise RuntimeError('missing disk')
   data=dict(key=key,active=True,time=time.monotonic(),utc=s.utc(),load=snap,device=d,remaining=[lim*G-d[k]+a[k] for k,lim in [('read_bytes',1020),('write_bytes',156)]],evidence=str(here/'io.jsonl'))
   publish(signal,data)
   if time.monotonic()-pulse>90:
    pulse=time.monotonic()
    with Path('C:/ATLAS-Research/VELOCITY-STATUS.md').open('a',encoding='utf8') as f: print(s.utc(),'Running',sys.argv[1],'GiB remaining reads, writes', [round(v/G,2) for v in data['remaining']], 'available MiB',snap['available']//2**20,'watchdog and disk counters live',here/'heartbeat.jsonl',file=f)
   if proc is None:proc=ps.Popen([sys.executable,'-X','utf8',str(here/'campaign_bpm.py'),*sys.argv[1:]],env=env)
   if proc.poll() is not None:
    reason='child exit '+str(proc.returncode);return proc.returncode
   time.sleep(.6)
 except BaseException as e:
  reason=str(e);raise
 finally:
  if 'halt' in locals():halt.set()
  publish(signal,dict(active=False,utc=s.utc(),reason=reason))
  if proc and proc.poll() is None:
   try:proc.wait(5)
   except sp.TimeoutExpired:
    for child in proc.children(recursive=True):
     if Path(child.exe()).parent.parent==here or Path(child.exe()).parent in [here,here/"instrument",here/"paced",here/"checker",here/"swapcpu",Path(os.environ['BPM_RESOURCES'])/'lab'/ 'direct',Path(os.environ['BPM_RESOURCES'])/'lab'/'standard']:child.kill()
    proc.kill();proc.wait()
  with (here/'watch.log').open('a') as f:print(s.utc(),key,reason,file=f)
if __name__=='__main__':sys.exit(supervise())






