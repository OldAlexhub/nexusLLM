"""No model state is persisted. Store aggregate clock evidence and checksums at frame boundaries."""
from pathlib import Path
import time,json,hashlib,platform
def frame(b,tag,j,stream,r,wall,start,until,device):
 assert platform.node().upper()=='SERVER-OAH'
 x=Path(str(stream)+'.'+str(j))
 witness=dict(frame=j,at=wall,stamp=b.s.utc(),limit=r.get('limit'),contentMs=r.get('content_ms'),digest=b.s.sha(x),device=device,ws=r['end']['ws'],private=r['end']['private'])
 b.s.write(b.here/'raw'/f'{tag}-{start:.6f}-{j}.frame',witness)
 if tag=='longSession':
  from monitor import state,G
  ref=json.loads((b.here/'raw/natural8.json').read_bytes())['events'][0]['result']
  assert r['ids'][:8]==ref['ids'] and r['prompt_ids']==ref['prompt_ids']
  remaining=1020-(device['read_bytes']-json.loads(state.read_bytes())['origin']['read_bytes'])/G
  times=r['content_ms'];span=(times[-1]-times[0])/max(1,len(times)-1)
  forecast=max(154,(times[0]+7*span)/1000)
  b.log(sessionFrame=j,elapsed=wall,remainingGiB=remaining,nextForecast=forecast)
  return forecast*1.15>780 or wall+forecast*1.1>until+175 or remaining<40+.30*forecast
 if tag!='progress':return False
 from monitor import state,G
 ref=json.loads((b.here/'raw/natural8.json').read_bytes())['events'][0]['result']
 assert r['ids'][:8]==ref['ids'] and r['prompt_ids']==ref['prompt_ids']
 if j<3 and (r.get('stop') or len(r['ids'])!=r['limit']):return True
 a=json.loads(state.read_bytes())['origin']
 remaining=1020-(device['read_bytes']-a['read_bytes'])/G
 nextN=[16,32,64,8][min(j,3)]
 times=r['content_ms']
 rate=(times[-1]-times[0])/max(1,len(times)-1)
 forecast=(times[0]+rate*(nextN-1))/1000
 reserve=40
 b.log(phase='progress',frame=j,elapsed=wall,remainingGiB=remaining,nextCap=nextN,projectedSec=forecast)
 if forecast*1.15>780 or remaining<reserve+.30*forecast or wall+1.10*forecast>until+175:return True
 return False


