from pathlib import Path
import sys,hashlib,json,platform
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from studio import review
from analyze import assess,paired
rows,q,e,stats=assess()
verified={}
for r in rows:
 f=base/'raw'/r['receipt'];a=json.loads(f.read_bytes())
 assert a['pin'] and a['host'].upper()=='SERVER-OAH' and a['duration']>0
 for x in a['events']:
  v=x['result']
  assert v['ids'] and v['prompt_ids'] and len(x['digest'])==64
  assert v['weight_bytes']==r['tensor']
  if a['mode'] in 'LM':
   c=v['cache'];assert c['backend_visits']>=c['binding_count']>0 and c['reads']==c['completed']
   assert max(c['peak_committed_bytes'],c['mapped_peak_bytes'])<=a['cap']*2**20
 verified[f.name]=hashlib.sha256(f.read_bytes()).hexdigest()
(base/'verified.json').write_text(json.dumps(verified,indent=1))
p=base/'raw/pair0B.json'
assert review(p)['evidence'] is None and review(p,True)['evidence']['trial']=='pair0B'
assert review(p,True,'wrong')['evidence'] is None and review(p,True,manifest={})['evidence'] is None
assert review(base/'hardware.json',True)['evidence'] is None
assert review(base/'raw/eval-sparse-business-8.json',True)['evidence'] is None
assert paired([1]*5)['p']==.0625
print('PASS receipts',len(verified),'quality',len(q),'pair combinations',len(e),'Studio enabled, disabled, host, hash, scope and failed record tests')
for p in [base/'raw/BF16-0L.json',base/'raw/BF16-1M.json']:
 result=review(p,True)
 assert result['inference']=='unchanged'
 ev=result['evidence']
 assert ev['experimental'] and not ev['liveEligible'] and 1.77<ev['ratio']<1.78 and ev['peakWS']<4*2**30 and ev['minimumAvailable']>6*2**30
for i in (0,1):
 records=[]
 for arm in ('L','M'):
  f=next(x for x in rows if x['tag']==f'BF16-{i}{arm}')
  a=json.loads((base/'raw'/f['receipt']).read_bytes())
  e=a['events'][0]
  assert e['correct'] and e['result']['weight_bytes']==61089832960 and e['result']['managed_bytes']==57982058496
  records.append((e['digest'],*[e['result'][k] for k in ['prompt_ids','ids','routes']]))
 assert records[0]==records[1]
print('PASS oversized paths, prompt, generated IDs, route and logits, experimental display only')
