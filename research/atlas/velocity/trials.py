from __main__ import b,check,status,guardtime,G,state
import json,os,sys,time,random,statistics,math
from pathlib import Path
here=b.here
P=json.loads((here/'protocol.json').read_bytes())
def get(tag):
 for f in b.raw.glob(tag+'*.json'):
  d=json.loads(f.read_bytes())
  if d['tag']==tag and d['exit']==0 and not d['reason'] and d['events'] and all('digest' in e for e in d['events']):return d
def gate(gb):
 guardtime();check('projection')
 orig=json.loads(state.read_bytes())['origin'];d=b.s.dev(0)
 rem=1020-(d['read_bytes']-orig['read_bytes'])/G
 b.log(projectedGiB=gb,availableGiB=rem)
 if rem<gb+12:raise RuntimeError('projected reads')
def run(tag,items,n,gb,flags='',threads=4,batch=32,**kw):
 prev=get(tag)
 if prev:return prev
 for k in ('PROFILE','PUBLIC','LOOKUP','ORDER'):
  os.environ.pop('VEL_'+k,None)
  if k in flags:os.environ['VEL_'+k]='1'
 os.environ['VEL_THREADS']=str(threads)
 gate(gb)
 status('Begin '+tag+' projected GiB '+str(gb))
 return b.run(tag,items,worker=kw.pop('worker','probe'),mode='L',session=True,cap=1280 if b.large_need else 512,batch=batch,tokens=n,**kw)
def old(tag):
 p=b.root.parent/'bpm/research/atlas/beyond-physical-memory/raw'/(tag+'.json')
 assert b.s.sha(p)==json.loads((here.parent/'beyond-physical-memory/verified.json').read_bytes())[p.name]
 return json.loads(p.read_bytes())
def compare(e,r):
 a=e['result'];o=r['result']
 return dict(logits=e['digest']==r['digest'],**{k:a[k]==o[k] for k in ('ids','routes','prompt_ids')})
def execute(stage):
 assert b.s.sha(here/'protocol.json')==(here/'protocol.sha256').read_text().strip()
 if b.large_need:
  for i in range(30):
   check('stable-headroom')
   if b.s.reason(b.s.snap(),b.large_need):raise RuntimeError('BF16 headroom')
   time.sleep(1)
 s=('sum','2+2? Only the digit.','4');a=('logic','Kim is older than Sam. Ali is older than Kim. Who is youngest? One name only.','Sam')
 if stage=='profile':
  for tag in ['BF16-0L','BF16-0M-retry','BF16-1L','BF16-1M','wide-0','wide-1']:
   d=old(tag);x=d['events'][0]['result']
   assert x['weight_bytes']==61089832960 and x['params']==30532122624 and d['events'][0]['correct'] and len(set(r[0] for r in x['routes']))==48
   b.log(verified=tag,wall=d['duration'],ttft=x['ttft_ms'],physical=d['device']['read_bytes'])
  d=run('diagnosis',[s],6,48,'PROFILE')
  result=compare(d['events'][0],old('wide-0')['events'][0]);b.log(profile=result)
  assert all(result.values()),result
 elif stage=='natural':
  d=run('natural8',[('natural',P['natural'],'')],8,90)
  x=d['events'][0]['result'];status(f"Natural {len(x['content_ms'])} content in {d['duration']:.2f}s")
 elif stage=='prefix':
  p=[('p1',P['public']+'3+4','7'),('p2',P['public']+'4+5','9')]
  r=run('prefix',[*p,a],6,175,'PUBLIC')
  fresh=run('fresh',[p[1]],6,85)
  b.log(prefixCheck=compare(r['events'][1],fresh['events'][0]),unrelated=compare(r['events'][2],old('wide-1')['events'][0]))
 else:
  import extra
  extra.execute(stage)


