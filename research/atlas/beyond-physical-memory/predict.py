"""Offline teacher-forced replay of public OLMoE routes. No speculative reads issued."""
import platform,json,time,statistics,csv,collections,hashlib
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('wrong host')
base=Path(__file__).resolve().parent
def requests():
 for ident,q,y in json.loads((base/'quality.json').read_bytes()):
  for p in sorted((base/'raw').glob('eval-sparse-'+ident+'*.json')):
   a=json.loads(p.read_bytes())
   if a['exit'] or a['reason'] or not a['events'] or 'digest' not in a['events'][0]:continue
   e=a['events'][0];r=e['result']
   if e['task']!=ident:continue
   assert a['batch']==64 and r['cache']['slots']==125
   trace=[]
   for j,(layer,*ids) in enumerate(r['routes']):
    assert layer==j%16 and len(ids)%8==0 and all(0<=x<64 for x in ids)
    trace.append((layer,sorted(set(ids)),len(ids)))
   assert sum(len(x) for _,x,_ in trace)==r['cache']['requests']
   yield ident,a['pin'],trace
   break
  else:break
def replay(data,frozen):
 t=time.perf_counter()
 # Count transition from the previous layer's first router choice set signature
 # (minimum id) to each selected ID. No lookahead across requests.
 trans=collections.defaultdict(collections.Counter);freq=collections.defaultdict(collections.Counter)
 cache=collections.OrderedDict();last={};step=0;out=[]
 for i,(name,pin,trace) in enumerate(data):
  prev=None;c=collections.Counter()
  if i==30:
   key=hashlib.sha256((pin+'|olmoe|16|64|batch64|v1').encode()).hexdigest()
   f=base/(key+'.state.json')
   if not frozen:
    f.write_text(json.dumps(dict(pin=pin,tr=[[l,x,dict(v)] for (l,x),v in trans.items()],freq=[(l,dict(v)) for l,v in freq.items()])))
   saved=json.loads(f.read_bytes());assert saved['pin']==pin
   restore=lambda v:collections.Counter({int(k):x for k,x in v.items()})
   trans=collections.defaultdict(collections.Counter,{(l,x):restore(v) for l,x,v in saved['tr']})
   freq=collections.defaultdict(collections.Counter,{l:restore(v) for l,v in saved['freq']})
  for layer,ids,n in trace:
   step+=1;need={(layer,x) for x in ids}
   c['raw']+=n;c['grouped']+=len(ids);c['runs']+=sum(j==0 or x!=ids[j-1]+1 for j,x in enumerate(ids))
   c['hits']+=sum(k in cache for k in need)
   if layer and prev is not None:
    for method,h in [('transition',trans[layer,prev]),('frequency',freq[layer])]:
     candidate=next(((layer,x) for x,_ in h.most_common(9) if (layer,x) not in cache),None)
     if candidate is not None:
      c[method+'Offers']+=1;c[method+'Useful']+=int(candidate in need)
   for k in sorted(need):
    if k in last:c['gap']+=step-last[k];c['returned']+=1
    last[k]=step
    cache[k]=True;cache.move_to_end(k)
   while len(cache)>125:cache.popitem(last=False)
   if i<30 or not frozen:
    if layer and prev is not None:trans[layer,prev].update(ids)
    freq[layer].update(ids)
   prev=min(ids)
  if i>=30:out.append(dict(task=name,frozen=frozen,**c))
 return out,time.perf_counter()-t
if __name__=='__main__':
 data=list(requests())
 assert len(data)>30
 rows=[]
 for frozen in (False,True):
  r,seconds=replay(data,frozen);rows+=r
  print(frozen,len(r),round(seconds,2),{k:sum(x.get(k,0) for x in r) for k in ['raw','grouped','runs','hits','transitionOffers','transitionUseful','frequencyOffers','frequencyUseful','gap','returned']})
 with (base/'prediction.csv').open('w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=sorted(set().union(*(x.keys() for x in rows))));w.writeheader();w.writerows(rows)
