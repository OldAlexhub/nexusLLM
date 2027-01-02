from trials import *
import ctypes as c,hashlib,tempfile
from ctypes import wintypes as wt
k=c.WinDLL('kernel32',use_last_error=True)
k.CreateFileW.restype=wt.HANDLE
k.VirtualAlloc.restype=c.c_void_p
def measure():
 gate(2)
 meta=json.loads((here/'candidate.json').read_bytes())
 tensor=meta['tensors'];size=meta['files'][0]['size']
 start=size-max(t['offset']+t['size'] for t in tensor.values() if t['shard']==0)
 assert start%32==0 and 0<start<16*2**20
 ptr=k.VirtualAlloc(None,12*2**20,0x3000,4);assert ptr
 report={}
 def bench(path,name,spans,save=None):
  h=wt.HANDLE(k.CreateFileW(str(path),-2147483648,1,None,3,0x20000000,None))
  assert h.value!=wt.HANDLE(-1).value
  d=b.s.dev(0);rows=[];begin=time.perf_counter()
  try:
   for offset,n in spans:
    check(name)
    delta=offset%4096;length=(delta+n+4095)//4096*4096
    assert length<=12*2**20
    count=wt.DWORD();t=time.perf_counter();cpu=time.process_time()
    if not k.SetFilePointerEx(h,c.c_longlong(offset-delta),None,0) or not k.ReadFile(h,c.c_void_p(ptr),length,c.byref(count),None):raise c.WinError(c.get_last_error())
    sec=time.perf_counter()-t
    assert count.value==length
    x=dict(offset=offset,requested=n,aligned=length,sec=sec,cpu=time.process_time()-cpu)
    if save:
     t=time.perf_counter();data=c.string_at(ptr+delta,n);x['copy']=time.perf_counter()-t
     x['sha256']=hashlib.sha256(data).hexdigest()
     if save!=True:save.write(data)
    rows.append(x)
    time.sleep(max(0,length/218e6-sec))
  finally:k.CloseHandle(h)
  report[name]=dict(rows=rows,physical=b.s.dev(0)['read_bytes']-d['read_bytes'],wall=time.perf_counter()-begin)
 rng=random.Random(31)
 bench(b.model,'seq',[(2**30+i*2**20,2**20) for i in range(128)])
 bench(b.model,'random',[(rng.randrange(1,8000000)*4096,4096) for i in range(256)])
 spans=[]
 for e in [3,10,23,28,39,44,63,78,88,99,103,124]:
  for role in ['gate','up','down']:
   x=tensor['blk.0.ffn_'+role+'_exps.weight'];assert not x['shard']
   unit=x['size']//128;spans.append((start+x['offset']+e*unit,unit))
 with tempfile.TemporaryDirectory(dir=here) as folder:
  p=Path(folder)/'slice.bin'
  with p.open('wb') as f:
   bench(b.model,'original',spans,f);f.flush();os.fsync(f.fileno())
  chunk=3*unit
  bench(p,'packed',[(i*chunk,chunk) for i in range(12)],True)
  with p.open('rb') as f:
   for row in report['original']['rows']:assert hashlib.sha256(f.read(row['requested'])).hexdigest()==row['sha256']
  report['verified']=True
 b.s.write(here/'storage.json',report)
