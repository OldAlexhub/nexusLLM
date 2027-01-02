import sys,time,os,json,hashlib,platform
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
import bench as b
from monitor import check,state,G
from bootid import boot
from contextlib import ExitStack
def status(text):
 d=b.s.dev(0);a=json.loads(state.read_bytes())['origin']
 left=[round(k-(d[n]-a[n])/G,2) for k,n in [(1020,'read_bytes'),(156,'write_bytes')]]
 with Path('C:/ATLAS-Research/VELOCITY-STATUS.md').open('a',encoding='utf8') as f: print(b.s.utc(),text,'Remaining GiB read/write',left,'Evidence',b.here,file=f)
 b.log(stage=text,remaining=left)
def guardtime():
 if time.time()-json.loads((b.here/'epoch.json').read_bytes())['start']>6*3600:raise RuntimeError('time limit')
def identity(stack):
 import ctypes as ct,msvcrt
 t=time.perf_counter()
 c=json.loads((b.here/'candidate.json').read_bytes())
 assert b.s.sha(b.here/'candidate.json')=='a8d49cbb0db6ae0cce36ad95bc485af55b3c81784e454e1255dc324326a6e10f'
 b.expected=c['total']; b.large_need=c['shared']+2816*b.s.MB
 b.pin=hashlib.sha256(''.join(x['lfs']['sha256'] for x in c['files']).encode()).hexdigest()
 k=ct.WinDLL('kernel32',use_last_error=True)
 k.CreateFileW.restype=ct.c_void_p
 for i,x in enumerate(c['files']):
  check('identity');p=b.root.parent/'model-data'/Path(x['rfilename']).name
  if not i:b.model=p
  h=k.CreateFileW(str(p),0x80000000-2**32,1,None,3,0,None)
  if h==ct.c_void_p(-1).value:raise ct.WinError(ct.get_last_error())
  f=stack.enter_context(os.fdopen(msvcrt.open_osfhandle(h,os.O_RDONLY|os.O_BINARY),'rb'))
  st=p.stat();assert st.st_size==x['size']
  key=[x['lfs']['sha256'],st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns,boot()]
  dest=b.here/f'identity{i}.local'
  if not dest.exists() or json.loads(dest.read_bytes())!=key:
   status('Full paced BF16 verification shard '+str(i))
   a=hashlib.sha256();start=time.perf_counter();last=start
   while data:=f.read(4194304):
    check('sha256');a.update(data)
    time.sleep(max(0,f.tell()/224e6-(time.perf_counter()-start)))
    if time.perf_counter()-last>75:status(f'Hash shard {i} {f.tell()} bytes');last=time.perf_counter()
   assert a.hexdigest()==key[0]
   b.s.write(dest,key)
   status(f'SHA256 verified {key[0]} {time.perf_counter()-start:.3f}s')
 b.log(identitySeconds=time.perf_counter()-t,pin=b.pin)
with b.exclusive(),ExitStack() as stack:
 try:
  check('start',True);guardtime()
  status('Admitted controlled stage '+' '.join(sys.argv[1:]))
  if 'olmoe' in sys.argv or 'q4' in sys.argv:b.preflight()
  else:identity(stack)
  if sys.argv[1]!='hash':
   from trials import execute
   execute(sys.argv[1])
  status('Completed '+' '.join(sys.argv[1:]))
 except Exception as e:
  b.log(pause=str(e));status('Stopped '+type(e).__name__+' '+str(e)[:120]);raise
