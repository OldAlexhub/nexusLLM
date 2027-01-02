"""Offline verification. Run after derive.py and reconcile.py. No model launch."""
import sys,json,hashlib,platform,csv
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
sys.path.insert(0,'.')
from analysis import rows
import prefix_audit
def j(p):return json.loads(Path(p).read_bytes())
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def table(n):return list(csv.DictReader(open(n+'.csv',encoding='utf8')))
assert sha('protocol.json')==Path('protocol.sha256').read_text().strip()
assert sha('candidate.json')=='a8d49cbb0db6ae0cce36ad95bc485af55b3c81784e454e1255dc324326a6e10f'
assert sum(j('hardware.json')['modules'])==2**35 and j('hardware.json')['host']=='SERVER-OAH'
verified=j('receipts.json')
for k,h in verified.items():assert sha(Path('raw')/k)==h
R={d['tag']:d for p,d in rows()};assert len(R)==len(verified)
for name,d in R.items():
 assert d['host'].upper()=='SERVER-OAH' and d['exit']==0 and not d['reason']
 for e in d['events']:
  x=e['result']
  assert len(e['digest'])==64
  if x['weight_bytes']==61089832960:
   assert d['pin']=='d30403ae9877cb261487ff5153df573a3bbaf7497227e35bf4de14f309aa062d'
   assert len(x['routes'])%48==0 and {r[0] for r in x['routes']}==set(range(48))
   assert all(len(r)>1 and (len(r)-1)%8==0 and min(r[1:])>=0 and max(r[1:])<128 for r in x['routes'])
  t=x.get('content_ms',[])
  assert all(0<=a<=b for a,b in zip(t,t[1:]))
for name in ['demand','diagnosis','wave','ageDemand']:
 old=Path('../beyond-physical-memory/raw')/('wide-1.json' if name=='ageDemand' else 'wide-0.json')
 if not old.exists():old=Path('../../../../bpm/research/atlas/beyond-physical-memory/raw')/old.name
 assert sha(old)==j('../beyond-physical-memory/verified.json')[old.name]
 a=R[name]['events'][0];b=j(old)['events'][0]
 assert a['digest']==b['digest'] and all(a['result'][k]==b['result'][k] for k in ['ids','prompt_ids','routes'])
assert len(table('pairs'))==10 and all(z['same']=='True' for z in table('pairs'))
assert len(table('dots'))==288 and all(abs(float(z['bf16Input'])-float(z['ggml']))<=2e-5*float(z['l1'])+1e-5 for z in table('dots'))
assert sum(int(z['uses']) for z in table('PER_EXPERT_PROFILE') if z['pass']=='1')==7528
for index in range(7):
 a=R[f'control-{index}-online']['events'][0];b=R[f'control-{index}-frozen']['events'][0]
 assert a['digest']==b['digest']
for k in [0,1]:assert R[f'lookup-{k}-on']['events'][0]['digest']==R[f'lookup-{k}-off']['events'][0]['digest']
assert len(j('primary.json'))==15
print('Verified',len(verified),'worker records and all regression controls')

