import sys,platform,os,time,json,hashlib,tempfile,statistics,csv
from pathlib import Path
if platform.node().upper()!='SERVER-OAH' or not os.getenv('BPM_KEY'):raise SystemExit(1)
def screen():
 from trials import b,gate,check,here
 gate(1)
 env=dict(os.environ,OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1',MKL_NUM_THREADS='1')
 p=b.ps.Popen([os.environ['VEL_PY'],here/'precision.py',b.model.parent],cwd=here,env=env,creationflags=b.sp.BELOW_NORMAL_PRIORITY_CLASS|b.sp.CREATE_NO_WINDOW)
 try:
  t=time.monotonic()
  while p.poll() is None:
   check('precision')
   if time.monotonic()-t>100:raise RuntimeError('micro timeout')
   time.sleep(.1)
  assert p.returncode==0
 finally:
  if p.poll() is None:p.kill()
def study():
 import numpy as np
 c=json.loads(Path('candidate.json').read_bytes())
 rng=np.random.default_rng(7031)
 report=[]
 with tempfile.TemporaryDirectory(dir='.') as folder:
  for layer in [0,23,47]:
   for e in [11,91]:
    for role in ['gate','up','down']:
     x=c['tensors'][f'blk.{layer}.ffn_{role}_exps.weight']
     i=x['shard'];src=c['files'][i]
     base=src['size']-max(v['offset']+v['size'] for v in c['tensors'].values() if v['shard']==i)
     n=x['size']//128
     with open(Path(sys.argv[1])/Path(src['rfilename']).name,'rb') as f:
      f.seek(base+x['offset']+e*n);raw=f.read(n)
     assert len(raw)==n
     shape=tuple(reversed(x['shape'][:2]))
     a=(np.frombuffer(raw,dtype='<u2').astype('<u4')<<16).view('<f4').reshape(shape)
     inputs=rng.standard_normal((shape[1],16),dtype='f')
     truth=a@inputs
     choices=[]
     for bits in [4,5,6,8,16,30]:
      start=time.perf_counter()
      if bits<16:
       z=a.reshape(-1,64);maxq=2**(bits-1)-1
       scales=(np.maximum(abs(z).max(1),1e-6)/maxq).astype('f2')
       q=np.clip(np.rint(z/scales[:,None]),-maxq,maxq).astype('i2')+maxq
       data=scales.tobytes()+np.packbits((q.ravel()[:,None]>>np.arange(bits,dtype='i2'))&1).tobytes()
      elif bits==16:data=a.astype('<f2').tobytes()
      else:data=raw
      encode=time.perf_counter()-start
      path=Path(folder)/'block.bin';path.write_bytes(data)
      size=path.stat().st_size;stored=path.read_bytes();assert data==stored
      start=time.perf_counter()
      if bits<16:
       scales2=np.frombuffer(stored,dtype='f2',count=len(scales)).astype('f')
       digits=np.unpackbits(np.frombuffer(stored,dtype='u1',offset=2*len(scales))).reshape(-1,bits)
       q2=digits.astype('i2')@(1<<np.arange(bits,dtype='i2'))
       out=((q2.reshape(-1,64)-maxq)*scales2[:,None]).reshape(shape)
      elif bits==16:out=np.frombuffer(stored,dtype='<f2').astype('f').reshape(shape)
      else:out=(np.frombuffer(stored,dtype='<u2').astype('<u4')<<16).view('<f4').reshape(shape)
      decode=time.perf_counter()-start
      t=time.perf_counter();y=out@inputs;mul=time.perf_counter()-t
      def error(s):return float(np.linalg.norm(y[:,s]-truth[:,s])/np.linalg.norm(truth[:,s]))
      choices.append([layer,e,role,'BF16' if bits==30 else 'FP16' if bits==16 else 'Q'+str(bits),size,encode,decode,mul,error(slice(8)),error(slice(8,None)),hashlib.sha256(data).hexdigest()])
     selected=next(row for row in choices if row[8]<=.025)
     for row in choices:report.append(row+[row is selected])
 with open('precision.csv','w',newline='') as f:
  w=csv.writer(f);w.writerow('layer expert role format bytes encode decode matmul calibration holdout sha selected'.split());w.writerows(report)
if __name__=='__main__':study()
