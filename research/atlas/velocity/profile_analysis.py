import platform,json,csv,statistics,collections,math
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
def write(name,header,rows):
 with open(name+'.csv','w',newline='',encoding='utf8') as f:
  c=csv.writer(f);c.writerow(header.split());c.writerows(rows)
def load(name):return json.loads(Path('raw',name+'.json').read_bytes())
def belady(groups,cap):
 future=collections.defaultdict(collections.deque)
 for i,g in enumerate(groups):
  for x in g:future[x].append(i)
 cache=set();miss=[]
 for i,g in enumerate(groups):
  assert len(g)<=cap
  for x in g:future[x].popleft()
  miss.append(len(g-cache))
  keep=cap-len(g)
  candidates=cache-g
  if len(candidates)>keep:
   candidates=set(sorted(candidates,key=lambda k:future[k][0] if future[k] else math.inf)[:keep])
  cache=candidates|g
 return miss
def profile(tag):
 d=load(tag);x=d['events'][0]['result']
 unit=9437184
 layers=[];experts=[];groups=[]
 agg=collections.defaultdict(float)
 for j,r in enumerate(x['routes']):
  p=j//48+1;l=r[0];hist=collections.Counter(r[1:])
  groups.append({(l,e) for e in hist})
  experts.extend([p,l,e,n,unit] for e,n in sorted(hist.items()))
  binds=[z for z in x['segments'] if z[0]==p and z[5]==l and z[2]==-1]
  seg=[z for z in x['segments'] if z[0]==p and z[5]==l and z[2]==expert_op]
  layers.append([p,l,len(r[1:]),len(hist),len(hist)*unit,sum(z[3] for z in binds),sum(z[3] for z in seg),sum(z[4] for z in seg)/1000])
 for p,name,op,ms,cpu,l in x['segments']:
  cat='binding' if op==-1 else 'expert' if op==expert_op else 'attention' if op==71 or name.startswith(('Qcur','Vcur','Kcur')) else 'other'
  agg[f'{p}-{cat}']+=ms
 write('PER_LAYER_PROFILE','pass layer assignments experts bytes bind_ms expert_segment_ms expert_cpu_ms',layers)
 write('PER_EXPERT_PROFILE','pass layer expert uses bytes',experts)
 write('segments','pass node op wall_ms cpu_us lastRouter',x['segments'])
 write('dots','pass layer expert projection fp32Input bf16Input ggml l1',x['dots'])
 misses=[]
 for cap in [139,512,1024,1536,2048,4096,6144]:
  m=belady(groups,cap)
  misses.append([cap,sum(m[:48])*unit,sum(m[48:])*unit])
 write('oracle','slots prompt_bytes next_bytes',misses)
 print(agg,len(x['dots']),misses)
 err=[abs(r[5]-r[6])/(2e-5*r[7]+1e-5) for r in x['dots']]
 print('failures',sum(t>1 for t in err),'max scaled',max(err,default=None))
if __name__=='__main__':
 ops=collections.Counter(z[2] for z in load('diagnosis')['events'][0]['result']['segments'])
 print(ops)
 expert_op=next(k for k,v in ops.items() if v==288)
 profile('diagnosis')

