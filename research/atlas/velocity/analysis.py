import json,csv,statistics as st,math,itertools,hashlib,platform,collections,sys
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
def write(key,items):
 if not items:return
 with open(key+'.csv','w',encoding='utf8',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(items[0]));w.writeheader();w.writerows(items)
def pct(a,p=.95):return sorted(a)[math.ceil(len(a)*p)-1] if a else None
def describe(a):
 return dict(n=len(a),mean=st.mean(a),median=st.median(a),sd=st.stdev(a) if len(a)>1 else None,p95=pct(a))
def rows():
 for p in sorted(Path('raw').glob('*.json')):
  r=json.loads(p.read_bytes())
  if r['reason'] or r['exit'] or not r['events'] or not all('digest' in e for e in r['events']):continue
  yield p,r
def metrics():
 results=[];requests=[];traces=[];integrity={};grade=[];byname={}
 for p,d in rows():
  name=d['tag'];assert name not in byname;byname[name]=d
  integrity[p.name]=hashlib.sha256(p.read_bytes()).hexdigest()
  events=d['events'];last=0;lastBytes=d['initial']['read_bytes'];total=0;allgaps=[]
  cpu=[s for s in d['samples'] if 'cpuSec' in s]
  for j,e in enumerate(events):
   x=e['result'];wall=(e['at']-last);last=e['at']
   assert 0<len(x['ids'])<=d['tokens']
   assert x['weight_bytes'] in [61089832960,18550716416,4211730432]
   if d['mode']=='L':
    c=x['cache']
    assert c['reads']==c['completed'] and c['backend_visits']>=c['binding_count']>0 and max(c['peak_committed_bytes'],c['mapped_peak_bytes'])<=d['cap']*2**20
   stamps=x.get('content_ms',[]);n=len(stamps)
   if 'content_ms' in x:assert len(x['ids'])==n+int(x.get('stop',False))
   gaps=[(v-u)/1000 for u,v in zip(stamps,stamps[1:])]
   allgaps+=gaps
   byte=e['device']['read_bytes']-lastBytes;lastBytes+=byte
   if n and x['weight_bytes']>2**35:
    traces.append(dict(pin=d['pin'],started=j==0,wall=wall*1000,contentMs=stamps))
   total+=n
   requests.append(dict(tag=name,frame=j,task=e['task'],wall=wall,readGB=byte/1e9,content=n if 'content_ms' in x else None,stop=x.get('stop',False) if 'content_ms' in x else None,firstMs=stamps[0] if n else None,secondMs=stamps[1] if n>1 else None,requestFirstMs=stamps[0]-x['ready_ms'] if n else None,decodeTPS=len(gaps)/sum(gaps) if gaps and sum(gaps)>0 else None,medianTPS=1/st.median(gaps) if gaps and st.median(gaps)>0 else None,p95s=pct(gaps),prefillMs=x['prefill_ms'],nativeSamplingMs=x['ttft_ms'],elapsedMs=x['total_ms'],cpuUs=x['end']['cpu_us'],faults=x['end']['faults'],private=x['end']['private'],ws=x['end']['ws'],hit=x['cache'].get('hits'),evictions=x['cache'].get('evictions'),digest=e['digest']))
   if name.startswith('grade-'):
    text=x['text'].split('<|im_end|>')[0].split('<|endoftext|>')[0].strip();target=e['expected']
    ended=bool(x.get('stop'))
    if e['task']=='long':reason='manual';ok=False
    elif not ended:reason='limit';ok=False
    elif text==target:reason='exact';ok=True
    elif text.casefold()==target.casefold() or text.strip('. !\n`"')==target:reason='format';ok=False
    else:reason='other failure';ok=False
    grade.append(dict(tag=name,task=e['task'],n=n,words=len(text.split()),status=reason,passExact=ok,seconds=d['duration'],stop=ended))
  physical=d['device']['read_bytes']
  elapsed=d['duration'];secs=cpu[-1]['cpuSec'] if cpu else None
  results.append(dict(tag=name,seconds=elapsed,count=len(events),tensor=x['weight_bytes'],mode=d['mode'],threads=d['threads'],batch=d['batch'],cap=d['cap'],tokens=total or None,readGB=physical/1e9,writeGB=d['device']['write_bytes']/1e9,GBperToken=physical/1e9/total if total else None,CPUsec=secs,cpuPerToken=secs/total if secs and total else None,cores=secs/elapsed if secs else None,decodeTPS=len(allgaps)/sum(allgaps) if allgaps and sum(allgaps)>0 else None,overallTPS=total/elapsed if total else None,p95s=pct(allgaps),minAvailable=min(s['available'] for s in d['samples']),peakWS=max([s['peakWS'] for s in cpu]+[x['end']['peakWS']]),peakPrivate=max([s['peakPrivate'] for s in cpu]+[x['end']['peakPrivate']]),shutdown=elapsed-last,logits=e['digest']))
 write('runs',results);write('requests',requests);write('grades',grade)
 Path('public-traces.json').write_text(json.dumps(traces))
 Path('receipts.json').write_text(json.dumps(integrity,indent=1))
 print(len(results),'workers',len(requests),'requests',len(traces),'oversized')
 return byname
def pairs(R):
 data=[]
 for i in range(10):
  if not all(f'paired-{i}-{j}' in R for j in 'AL'):continue
  a,l=[R[f'paired-{i}-{j}'] for j in 'AL']
  u,v=[d['events'][0] for d in [a,l]]
  same=all(u['result'][k]==v['result'][k] for k in ['prompt_ids','routes','ids']) and u['digest']==v['digest']
  data.append(dict(block=i,fixture=i%5,first='stock' if a['at']<l['at'] else 'bound',stock=a['duration'],bound=l['duration'],diff=l['duration']-a['duration'],same=same))
 if not data:return
 write('pairs',data)
 if len(data)<10:return
 delta=[r['diff'] for r in data]
 summary={k:describe([r[k] for r in data]) for k in ['stock','bound','diff']}
 v=[st.mean(delta[i::5]) for i in range(5)]
 rng=2.776445*st.stdev(v)/math.sqrt(5)
 summary['fixtureMeans']=v
 summary['interval']=[st.mean(v)-rng,st.mean(v)+rng]
 summary['p']=sum(abs(sum(u*w for u,w in zip(v,b)))>=abs(sum(v))-1e-10 for b in itertools.product([-1,1],repeat=5))/32
 summary['pairedPlanningN']=math.ceil((2.802*st.stdev(v)/(.10*summary['stock']['mean']))**2)
 Path('paired.json').write_text(json.dumps(summary,indent=1))
 print(summary)
if __name__=='__main__':pairs(metrics())

