import sys,platform,json,time,collections
from pathlib import Path
sys.path.append(str(Path(__file__).parent))
from bench import s,here,ps,home,lab
G=2**30
state=here/'budget.json'
hist=collections.deque()
last=0
def check(tag,start=False):
 global last,swap
 if platform.node().upper()!='SERVER-OAH':raise RuntimeError('host')
 lab.guard()
 x=s.snap()
 s.reserve=max(6*G,x['physical']//5)
 d=s.dev(0)
 now=time.monotonic()
 v=ps.swap_memory()
 if not d or not v.total or s.reason(x) or x['diskFree']<96*G:raise RuntimeError('counter or reserve')
 if not state.exists():
  if not start:raise RuntimeError('ledger missing')
  s.write(state,dict(origin=d,boot=ps.boot_time()))
 a=json.loads(state.read_bytes())
 from bootid import boot
 c=json.loads((here/'continuity.json').read_bytes())
 if c['original']!=a or boot()!=c['guid'] or any(d[k]<c['counters'][k] for k in ['read_bytes','write_bytes']):raise RuntimeError('reconcile after reboot')
 for k,lim in [('read_bytes',1020),('write_bytes',156)]:
  if not 0<=d[k]-a['origin'][k]<lim*G:raise RuntimeError('counter reset or ceiling')
 if start:swap=v.used
 if v.used-swap>G//4:raise RuntimeError('pagefile growth')
 hist.append((now,d['read_bytes']+d['write_bytes']))
 while len(hist)>1 and hist[1][0]<=now-30:hist.popleft()
 if now-hist[0][0]>=30 and (hist[-1][1]-hist[0][1])/(now-hist[0][0])>400e6:raise RuntimeError('storage saturation')
 if start or now-last>=5:
  last=now
  with (here/'heartbeat.jsonl').open('a') as f:print(json.dumps(dict(at=s.utc(),tag=tag,start=start,device=d,swap=v.used,load=x)),file=f)
 if Path(sys.argv[0]).name=='campaign_bpm.py':
  from watch import valid
  from handoff import read
  import os
  key=os.environ.get('BPM_KEY','')
  if not key or not valid(read(here/('watch-'+key+'.json')),key,time.monotonic()):raise RuntimeError('supervisor stale')


