import sys,platform,struct,math,array,csv,json,statistics as st
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from analyze import write,paired
def event(r):
 a=json.loads((base/'raw'/r['receipt']).read_bytes())
 return a['events'][0]
def nextdiff(x,y):
 return next((i for i,(a,b) in enumerate(zip(x,y)) if a!=b),min(len(x),len(y)) if len(x)!=len(y) else None)
def units(routes):
 return [(r[0],tuple(sorted(r[j:j+8]))) for r in routes for j in range(1,len(r),8)]
def logit(tag):
 f=(base/(tag+'.nxlg')).read_bytes()
 magic,width=struct.unpack_from('<4sI',f);assert magic==b'NXLG'
 stride=(width+1)*4
 assert (len(f)-8)%stride==0
 return [array.array('f',f[j+4:j+stride]) for j in range(8,len(f),stride)]
def compare(ref,x):
 a,b=event(ref),event(x)
 assert a['result']['prompt_ids']==b['result']['prompt_ids'] and ref['pin']==x['pin']
 return dict(ids=a['result']['ids']==b['result']['ids'],logits=a['digest']==b['digest'],routes=a['result']['routes']==b['result']['routes'])
def analyze():
 by={x['tag']:x for x in csv.DictReader(open(base/'metrics.csv',encoding='utf8'))}
 rows=[];live=[];speed=[];stats=[]
 for i in (0,4):
  ref=by[f'kernel-{i}-original'];a=event(ref)['result']
  for role in ['stockplainON','stockplainOFF','stockhookON','stockhookOFF','boundhookON','boundhookOFF']:
   key=f'kernel-{i}-{role}';x=by[key];b=event(x)['result']
   diffs=[];first=None
   for j,(u,v) in enumerate(zip(logit(ref['tag']),logit(key))):
    assert len(u)==len(v)
    if u!=v and first is None:first=(j,nextdiff(u,v))
    diffs.extend(abs(aa-bb) for aa,bb in zip(u,v))
    if a['ids'][j]!=b['ids'][j]:break
   assert all(map(math.isfinite,diffs))
   rows.append(dict(item=i,variant=role,**compare(ref,x),firstToken=nextdiff(a['ids'],b['ids']),firstRouteGroup=nextdiff(a['routes'],b['routes']),firstSet=nextdiff(units(a['routes']),units(b['routes'])),firstLogit=first,maxAbs=max(diffs),meanAbs=st.mean(diffs),values=len(diffs),tensor=x['tensor'],readGB=x['readGB'],wall=x['seconds']))
 write('kernel-comparison.csv',rows)
 print('kernel',[(x['variant'],x['item'],x['logits'],x['routes'],round(x['maxAbs'],5)) for x in rows])
 for i in range(5):
  for batch in (8,64):
   ref=by[f'speed-{i}-{batch}-A'];x=by[f'speed-{i}-{batch}-L']
   speed.append(dict(block=i,batch=batch,stock=float(ref['seconds']),atlas=float(x['seconds']),stockReadGB=float(ref['readGB']),atlasReadGB=float(x['readGB']),**{k:v for k,v in compare(ref,x).items() if k!='routes'}))
  key=f'live-{i}-reference'
  if key not in by:continue
  for arm in ('off','online','frozen'):
   if f'live-{i}-{arm}' not in by:continue
   x=by[f'live-{i}-{arm}'];c=event(x)['result']['cache']
   assert c['forecastBytes']>=c['forecastUsefulBytes'] and c['reads']==c['completed']
   live.append(dict(block=i,arm=arm,**compare(by[key],x),seconds=float(x['seconds']),cpu=float(x['cpuSec']),logical=int(x['logicalRead']),device=float(x['readGB'])*1e9,aligned=c['aligned_read_bytes'],requests=c['requests'],hits=c['hits'],payload=c['payload_bytes'],offers=c['usefulForecasts']+c['wastedForecasts'],useful=c['usefulForecasts'],usedBytes=c['forecastUsefulBytes'],wastedBytes=c['forecastBytes']-c['forecastUsefulBytes'],predictMs=c['forecastMs'],prefetchWaitMs=c['forecastWaitMs']))
 write('matched-speed.csv',speed);write('live.csv',live)
 for b in [8,64]:
  g=[x for x in speed if x['batch']==b]
  stats.append(dict(contrast=f'atlas-stock{b}',metric='seconds',**paired([x['atlas']-x['stock'] for x in g])))
  print(b,*(round(st.mean(x[k] for x in g),4) for k in ['stock','atlas']),sum(x['logits'] for x in g),sum(x['ids'] for x in g))
 if len(live)==15:
  for arm in ['off','online','frozen']:
   g=[x for x in live if x['arm']==arm]
   print(arm,{k:round(sum(x[k] for x in g),3) for k in ['ids','logits','routes','seconds','cpu','logical','device','aligned','offers','useful','usedBytes','wastedBytes']})
   if arm!='off':
    for k in ['seconds','device','logical','aligned','cpu']:
     stats.append(dict(contrast=arm+'-off',metric=k,**paired([x[k]-y[k] for x,y in zip(g,[v for v in live if v['arm']=='off'])])))
 write('follow-statistics.csv',stats)
if __name__=='__main__':analyze()
