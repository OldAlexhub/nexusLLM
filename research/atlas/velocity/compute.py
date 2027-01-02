import os,platform,time,json
from pathlib import Path
if platform.node().upper()!='SERVER-OAH' or not os.getenv('BPM_KEY'):raise SystemExit(1)
import numpy as np
features=np._core._multiarray_umath.__cpu_features__
assert features['AVX2'] and features['FMA3']
rows=[]
def measure(kind,op,units):
 op()
 for i in range(7):
  start=time.perf_counter();op();delta=time.perf_counter()-start
  rows.append([kind,units,delta,units/delta])
x=np.ones(32*2**20,dtype='f');y=np.zeros_like(x)
measure('copy bytes one way',lambda:np.copyto(y,x),x.nbytes)
del x,y
for n in [1,32,512]:
 a=np.full((n,2048),.125,dtype='f');b=np.full((2048,768),.25,dtype='f')
 measure(f'FP32 matmul {n}',lambda:a@b,2*n*2048*768)
 assert np.all(a@b==64)
print(json.dumps(dict(rows=rows,features=[k for k,v in features.items() if v],numpy=np.__version__)))
