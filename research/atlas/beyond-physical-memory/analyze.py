import csv,json,sys,platform,statistics as st,math,itertools,hashlib,re
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
def write(name,rows):
 if not rows:return
 with (base/name).open('w',newline='',encoding='utf-8') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def paired(d):
 n=len(d);avg=st.mean(d)
 half=2.776445105*st.stdev(d)/math.sqrt(5) if n==5 else None
 p=sum(abs(sum(a*b for a,b in zip(d,x)))>=abs(sum(d))-1e-8 for x in itertools.product([-1,1],repeat=n))/2**n
 return dict(n=n,mean=avg,median=st.median(d),lower=avg-half if half is not None else None,upper=avg+half if half is not None else None,p=p)
def assess():
 rows=[];trials={};quality=[];failed=[];equiv=[];timing=[]
 for p in sorted((base/'raw').glob('*.json')):
  a=json.loads(p.read_bytes());tag=a['tag'];events=a['events']
  if a['exit'] or a['reason'] or not events or any('digest' not in e for e in events):
   failed.append(dict(file=p.name,exit=a['exit'],reason=a['reason'],seconds=a['duration'],read=a['device']['read_bytes']));continue
  if tag in trials:raise ValueError(tag)
  trials[tag]=a
  rr=[e['result'] for e in events];r=rr[-1];m=a['samples'];c=r['cache']
  sec=a['duration'];read=a['device']['read_bytes']/1e9;tokens=sum(len(x['ids']) for x in rr);ok=sum(e['correct'] for e in events)
  ws=max([x['end']['peakWS'] for x in rr]+[x.get('peakWS',0) for x in m])
  pr=max([x['end']['peakPrivate'] for x in rr]+[x.get('peakPrivate',0) for x in m])
  row=dict(tag=tag,receipt=p.name,mode=a['mode'],policy=a['method'] or a['policy'],pin=a['pin'],params=r['params'],tensor=r['weight_bytes'],ratio=r['weight_bytes']/2**35,capMiB=a['cap'],batch=a['batch'],session=a['session'],requests=len(events),correct=ok,seconds=sec,activeSec=sum(x['total_ms'] for x in rr)/1000,TTFTms=st.median(x['ttft_ms'] for x in rr),tokens=tokens,decodeTPS=1000*tokens/sum(x['decode_ms'] for x in rr),promptTPS=1000*sum(len(x['prompt_ids']) for x in rr)/sum(x['prefill_ms'] for x in rr),wallTPS=tokens/sec,peakWSMiB=ws/2**20,peakPrivateMiB=pr/2**20,minAvailableMiB=min(x['available'] for x in m)/2**20,cacheStart=a['before']['cache'],cacheEnd=a['after']['cache'],readGB=read,writeGB=a['device']['write_bytes']/1e9,logicalRead=max(x.get('logicalRead',0) for x in m),logicalWrite=max(x.get('logicalWrite',0) for x in m),faults=max(x.get('faults',0) for x in m),cpuSec=max(x.get('cpuSec',0) for x in m),expertRequests=c.get('requests'),expertHits=c.get('hits'),explicitBytes=c.get('aligned_read_bytes'),mappedViewResident=c.get('resident_end_bytes') if a['mode']=='L' else None,amplification=read*1e9/r['weight_bytes'],correctPerMinute=60*ok/sec,tokensPerGB=tokens/read if read else None,correctPerGB=ok/read if read else None)
  rows.append(row)
  if tag.startswith('eval-'):
   e=events[0];ans=r['text'].split('<|endoftext|>')[0].split('<|im_end|>')[0].strip()
   target=e['expected']
   quality.append(dict(tag=tag,category=e['task'].rsplit('-',1)[0],exact=int(e['correct']),strict=int(ans==target),contains=int(bool(re.search(r'(?<!\w)'+re.escape(target)+r'(?!\w)',ans,re.I))),atLimit=int(len(r['ids'])==a['tokens'])))
  if tag.startswith('paced-'):
   for e in events:
    x=e['result'];timing.append(dict(tag=tag,sec=e['at'],task=e['task'],active=x['total_ms']/1000,ws=x['end']['ws'],private=x['end']['private'],read=e['device']['read_bytes']-a['initial']['read_bytes'],hits=x['cache']['hits'],requests=x['cache']['requests']))
 for i in range(5):
  group=[trials[f'pair{i}{k}'] for k in 'ABLMH' if f'pair{i}{k}' in trials]
  for a,b in itertools.combinations(group,2):
   x,y=[o['events'][0] for o in [a,b]]
   assert a['pin']==b['pin'] and a['batch']==b['batch']==8 and x['task']==y['task']
   equiv.append(dict(block=i,left=a['tag'],right=b['tag'],task=x['task'],prompt=x['result']['prompt_ids']==y['result']['prompt_ids'],ids=x['result']['ids']==y['result']['ids'],digest=x['digest']==y['digest']))
 results=[]
 lookup={r['tag']:r for r in rows}
 for left,right in ['LA','LB','LM','HL','MA','BA']:
  for k in ('seconds','readGB','decodeTPS'):
   d=[lookup[f'pair{i}{left}'][k]-lookup[f'pair{i}{right}'][k] for i in range(5) if all(f'pair{i}{x}' in lookup for x in (left,right))]
   if d:results.append(dict(contrast=left+'-'+right,outcome=k,**paired(d)))
 for fn,data in [('metrics',rows),('failures',failed),('quality',quality),('equivalence',equiv),('statistics',results),('endurance',timing)]:write(fn+'.csv',data)
 return rows,quality,equiv,results
if __name__=='__main__':
 rows,q,e,r=assess()
 print(len(rows),len(q),sum(x['exact'] for x in q),sum(x['contains'] for x in q))
 for x in rows:
  if x['tag'].startswith(('pair','probe','paced','BF16')):print(x['tag'],*(round(x[k],4) for k in ['seconds','readGB','decodeTPS','peakWSMiB','peakPrivateMiB']))

