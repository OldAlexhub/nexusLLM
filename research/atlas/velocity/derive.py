import sys;sys.path.insert(0,'.')
from analysis import *
import datetime as dt
def J(p):return json.loads(Path(p).read_bytes())
def read(name):return list(csv.DictReader(open(name+'.csv',encoding='utf8')))
def storage():
 measures=[]
 for name,d in J('storage.json').items():
  if name=='verified':continue
  rows=d['rows'];n=sum(x['aligned'] for x in rows);active=sum(x['sec'] for x in rows)
  measures.append(dict(kind=name,ops=len(rows),aligned=n,readSec=active,wallSec=d['wall'],MBps=n/active/1e6,pacedMBps=n/d['wall']/1e6,cpu=sum(x['cpu'] for x in rows),copy=sum(x.get('copy',0) for x in rows),p95ms=pct([x['sec']*1000 for x in rows]),physical=d['physical']))
 write('storage-metrics',measures)
def ends(d,key=''):
 seconds=d['duration'];start=d['initial'];last=0;out=[];events=d['events']
 for j,e in enumerate(events):
  x=e['result'];signals=[s[0] for s in d['signals'] if s[1]=='VEL_CONTENT' and int(s[2])==j]
  frames=[s[0] for s in d['signals'] if s[1]=='VEL_FRAME' and int(s[2])==j]
  assert len(signals)==len(x['content_ms']) and len(frames)==1
  first=signals[0];samples=[s for s in d['samples'] if last<s['sec']<=e['at'] and 'cpuSec' in s]
  near=min(samples,key=lambda s:abs(s['sec']-first))
  n=len(signals);gaps=[b-a for a,b in zip(signals,signals[1:])]
  gb=(e['device']['read_bytes']-start['read_bytes'])/1e9
  nextgb=(e['device']['read_bytes']-near['device']['read_bytes'])/1e9
  out.append(dict(frame=j,cap=x['limit'],n=n,stop=x.get('stop',False),wall=e['at']-last,arrivalSec=frames[0],firstFromFrame=first-frames[0],firstFromLaunch=first,secondFromFrame=signals[1]-frames[0],medianTPS=1/st.median(gaps),p95sec=pct(gaps),postFirstTPS=len(gaps)/sum(gaps),overallTPS=n/(e['at']-last),readGB=gb,GBperToken=gb/n,postFirstGBperToken=nextgb/(n-1),cpuPerToken=(samples[-1]['cpuSec']-samples[0]['cpuSec'])/n,peakWS=max(s['ws'] for s in samples),privateEnd=x['end']['private'],mappedEnd=x['residency']['mapped']*x['residency']['pageBytes'],minAvailable=min(s['available'] for s in samples),faults=samples[-1]['faults']-samples[0]['faults'],hits=x['cache']['hits']-x['cacheStart']['hits'],lookups=x['cache']['requests']-x['cacheStart']['requests'],activeSec=x['total_ms']/1000))
  start=e['device'];last=e['at']
 write(key+'generation',out)
 checks=[]
 for t in [300,900,1800,3600]:
  if seconds<t:continue
  sam=[s for s in d['samples'] if s['sec']<=t and 'cpuSec' in s]
  checks.append(dict(sec=t,completed=sum(e['at']<=t for e in events),emitted=sum(s[0]<=t and s[1]=='VEL_CONTENT' for s in d['signals']),peakWS=max(s['peakWS'] for s in sam),minAvailable=min(s['available'] for s in sam),readGB=(sam[-1]['device']['read_bytes']-d['initial']['read_bytes'])/1e9,private=sam[-1]['private'],cpu=sam[-1]['cpuSec'],faults=sam[-1]['faults']))
 write(key+'checkpoints',checks)
def main():
 R=metrics();pairs(R);storage()
 if 'progress' in R:ends(R['progress'])
 if 'longSession' in R:ends(R['longSession'],'long-')
 modules=[]
 for row in read('precision'):
  if row['format'] not in modules:modules.append(row['format'])
 table=[]
 for name in modules+['mixed']:
  r=[x for x in read('precision') if (x['selected']=='True' if name=='mixed' else x['format']==name)]
  table.append(dict(kind=name,stored=sum(int(x['bytes']) for x in r),meanError=st.mean(float(x['holdout']) for x in r),maxError=max(float(x['holdout']) for x in r),encode=sum(float(x['encode']) for x in r),unpack=sum(float(x['decode']) for x in r),mul=sum(float(x['matmul']) for x in r)))
 write('precision-summary',table)
 spec=[]
 for k,r in R.items():
  if not k.startswith('lookup'):continue
  x=r['events'][0]['result'];z=x.get('lookup',[])
  spec.append(dict(tag=k,tensor=x['weight_bytes'],wall=r['duration'],count=len(x.get('content_ms',[])),ttft=x['ttft_ms'],graphs=len(z),drafts=sum(y[2] for y in z),accept=sum(y[3] for y in z),reject=sum(y[2]-y[3] for y in z),verifyMs=sum(y[1] for y in z),draftMs=sum(y[0] for y in z),readGB=r['device']['read_bytes']/1e9,peak=x['end']['peakWS'],digest=r['events'][0]['digest']))
 write('speculation',spec)
 dw=[json.loads(line) for line in open('windows.jsonl') if line.strip()]
 pdh=[]
 for name,d in R.items():
  if d['duration']<8:continue
  start=dt.datetime.fromisoformat(d['at'])-dt.timedelta(seconds=d['duration'])
  samples=[r['metrics'] for r in dw if 0<=(dt.datetime.fromisoformat(r['utc'])-start).total_seconds()<=d['duration']]
  for key in ['latency','queue','performance','diskBusy','pageReads','clock']:
   vals=[s[key] for s in samples if s.get(key)!=None]
   if vals:pdh.append(dict(tag=name,metric=key,**describe(vals)))
 write('pdh',pdh)
if __name__=='__main__':main()


