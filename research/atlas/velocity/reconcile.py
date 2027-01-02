from pathlib import Path
import json,hashlib,csv,platform,statistics
assert platform.node().upper()=='SERVER-OAH'
def J(path):return json.loads(path.read_bytes())
r=Path('raw')
ref=J(r/'natural8.json')['events'][0]['result']
out=[]
for path in sorted(r.glob('progress*.json'),key=lambda p:J(p)['at']):
 d=J(path)
 if d['tag']!='progress':continue
 last=0;disk=d['initial']['read_bytes']
 previous=[]
 for j,e in enumerate(d['events']):
  x=e['result'];ids=x['ids']
  matches=[f for f in r.glob(f'progress-*-{j}.frame') if J(f)['device']==e['device']]
  assert len(matches)==1
  f=J(matches[0]);assert f['contentMs']==x['content_ms']
  assert ids[:8]==ref['ids'] and x['prompt_ids']==ref['prompt_ids']
  assert ids[:min(len(ids),len(previous))]==previous[:min(len(ids),len(previous))]
  previous=ids
  if e.get('digest'):assert f['digest']==e['digest']
  if j==0:assert f['digest']==J(r/'natural8.json')['events'][0]['digest']
  cnt=len(x['content_ms']);gaps=[(b-a)/1000 for a,b in zip(x['content_ms'],x['content_ms'][1:])]
  out.append(dict(run=path.name,interrupted=bool(d['reason']),receipt=matches[0].name,frame=j,limit=x['limit'],content=cnt,stop=x.get('stop',False),elapsed=e['at'],wall=e['at']-last,first=x['content_ms'][0]/1000,postFirstTPS=len(gaps)/sum(gaps),readGB=(e['device']['read_bytes']-disk)/1e9,logits=f['digest']))
  disk=e['device']['read_bytes'];last=e['at']
 print(path,d['reason'],d['duration'],[len(e['result']['ids']) for e in d['events']],sum(z[1]=='VEL_CONTENT' for z in d['signals']))
with open('all-frames.csv','w',newline='') as f:
 w=csv.DictWriter(f,fieldnames=out[0].keys());w.writeheader();w.writerows(out)

