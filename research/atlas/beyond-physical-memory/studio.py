"""Read-only offline Studio evidence adapter. Never changes the running model."""
import platform,json,hashlib
from pathlib import Path
def review(receipt,enabled=False,host=None,manifest=None):
 fallback={'inference':'unchanged','evidence':None}
 if not enabled or platform.node().upper()!='SERVER-OAH' or (host and host!='SERVER-OAH'):return fallback
 try:
  root=Path(__file__).resolve().parent
  h=json.loads((root/'hardware.json').read_text('utf-8-sig'))
  if h['host']!='SERVER-OAH' or 'i5-12500' not in h['cpu'] or sum(h['modules'])!=2**35 or h['drive']!=0 or h['health']!='Healthy':return fallback
  p=Path(receipt).resolve(strict=True)
  if p.parent!=root/'raw' or p.suffix!='.json':return fallback
  pins=json.loads((root/'verified.json').read_bytes()) if manifest is None else manifest
  data=p.read_bytes()
  if pins.get(p.name)!=hashlib.sha256(data).hexdigest():return fallback
  a=json.loads(data)
  if a['host'].upper()!='SERVER-OAH' or a['exit'] or a['reason'] or not a['events'] or not all('digest' in e for e in a['events']):return fallback
  return dict(inference='unchanged',evidence=dict(trial=a['tag'],pin=a['pin'],experimental=True,liveEligible=False,ratio=a['events'][0]['result']['weight_bytes']/sum(h['modules']),peakWS=max(x['end']['peakWS'] for x in [e['result'] for e in a['events']]),minimumAvailable=min(x['available'] for x in a['samples']),seconds=a['duration'],deviceReadBytes=a['device']['read_bytes'],matchedAnswers=sum(e['correct'] for e in a['events']),requests=len(a['events'])))
 except (ValueError,TypeError,KeyError,OSError,AttributeError):return fallback
if __name__=='__main__':
 import argparse
 p=argparse.ArgumentParser()
 p.add_argument('receipt');p.add_argument('--enable',action='store_true')
 a=p.parse_args();print(json.dumps(review(a.receipt,a.enable)))

