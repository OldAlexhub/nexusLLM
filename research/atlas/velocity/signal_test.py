import sys,tempfile,threading,time,json,subprocess,platform
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from handoff import publish,read,locked
from watch import valid
with tempfile.TemporaryDirectory(dir=base) as folder:
 p=Path(folder)/'test-key.json'
 def accept():
  try:return valid(read(p),'expected',time.monotonic())
  except (OSError,RuntimeError,TypeError,AttributeError,ValueError):return False
 assert not accept()
 for raw in ['{','null','[]','{}','{"key":"expected","active":true,"time":"bad"}']:
  p.write_text(raw);assert not accept()
 for key,active,age in [('expected',True,3),('bad',True,0),('expected',False,0),('expected',True,-1)]:
  publish(p,dict(key=key,active=active,time=time.monotonic()-age));assert not accept()
 publish(p,dict(key='expected',active=True,time=time.monotonic()))
 assert accept();ready=threading.Event()
 def block():
  with locked(p):ready.set();time.sleep(.9)
 t=threading.Thread(target=block);t.start();assert ready.wait(2)
 begin=time.monotonic()
 try:read(p);raise AssertionError('accepted busy lock')
 except RuntimeError as e:assert str(e)=='supervisor contention'
 elapsed=time.monotonic()-begin
 t.join()
 assert .48<=elapsed<.9 and accept()
 result=subprocess.check_output([sys.executable,base/'handoff.py']).decode().strip()
 print(result,elapsed)
 (base/'guard-tests.json').write_text(json.dumps(dict(concurrent=result,blockedSeconds=elapsed,missing='reject',malformed='reject',wrongKey='reject',stale='reject',future='reject',inactive='reject',recovered='yes')))
