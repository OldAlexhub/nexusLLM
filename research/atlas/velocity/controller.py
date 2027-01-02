"""Bounded CPU choice with no access to text, model logits or routing."""
from trials import *
def pilot():
 assert b.tiny
 path=here/'policy.json'
 train=[get('threads'+str(i)) for i in (1,2,4)]
 assert all(d and len(d['events'])==5 for d in train)
 def ids(d):return [e['result']['ids'] for e in d['events']]
 pool=sorted((d['duration'],d['threads']) for d in train if ids(d)==ids(train[-1]))
 assert len(pool)>1
 static=pool[0][1];alternate=pool[1][1]
 rng=random.Random(48)
 record=dict(static=static,alternate=alternate,ratios=[],version=1)
 if path.exists():
  record=json.loads(path.read_bytes());assert [record['static'],record['alternate'],record['version']]==[static,alternate,1]
 for i,item in enumerate(b.panel[5:12]):
  order=rng.sample(['online','frozen'],2)
  if i<len(record['ratios']):continue
  x=b.s.snap();gate(10)
  why=b.s.reason(x,b.lab.need(b.family,'L',512,512))
  if why:raise RuntimeError(why)
  choice=alternate if not record['ratios'] or statistics.mean([r['ratio'] for r in record['ratios'] if r['threads']==alternate])<1 else static
  if b.ps.cpu_percent(.2)>70:raise RuntimeError('busy host')
  arms={}
  for arm in order:
   t=static if arm=='frozen' else choice
   arms[arm]=run(f'control-{i}-{arm}',[item],12,6,threads=t)
   assert arms[arm]['threads']==t
  a=arms['online'];f=arms['frozen'];cmp=compare(a['events'][0],f['events'][0])
  b.log(controller=i,choice=choice,check=cmp)
  if not all(cmp.values()):raise RuntimeError('controller mismatch')
  record['ratios'].append(dict(threads=choice,ratio=a['duration']/f['duration']))
  b.s.write(path,record)
