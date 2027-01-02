import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from bench import *
from monitor import check
def done(tag,n=1):
 for f in raw.glob(tag+'*.json'):
  a=json.loads(f.read_bytes())
  if a['tag']==tag and not a['exit'] and not a['reason'] and len(a['events'])==n and all('digest' in e for e in a['events']):return a
def main():
 for line in (here/'freeze.txt').read_text('utf-16').splitlines():
  name,digest=line.split()
  if s.sha(here/name)!=digest:raise ValueError(name)
 check('idle',True)
 if 'screen' in sys.argv:
  for _ in range(30):
   check('sustained')
   why=s.reason(s.snap(),lab.need('sparse','A',0,512))
   if why:raise RuntimeError('sustained baseline '+why)
   time.sleep(1)
 time.sleep(5)
 check('idle-end')
 preflight()
 log(stock_qwen_need=lab.need('qmoe','A',0,512),reason=s.reason(s.snap(),lab.need('qmoe','A',0,512)))
 if 'screen' in sys.argv and tiny:
  for i,m in json.loads((here/'plan.json').read_bytes()):
   tag=f'pair{i}{m}'
   if done(tag):continue
   opts=dict(session=True,worker='adaptive',method='hybrid') if m=='H' else {}
   run(tag,[panel[i]],mode='L' if m=='H' else m,cap=0 if m in 'AB' else 256,policy='lru' if m in 'AB' else 'decay',**opts)
 from stages import stages
 stages(done)
 from wider import wider,gate_quality
 if 'wide' in sys.argv:wider(done)
 if 'quality' in sys.argv:
  for key,q,y in json.loads((here/'quality.json').read_bytes()):
   if not tiny:gate_quality()
   tag='eval-'+family+'-'+key
   if not done(tag):run(tag,[(key,q,y)],mode='L',batch=64,cap=512,tokens=64 if key.split('-')[0] in ['sql','programming','multi'] else 32)
with exclusive():
 try:main()
 except Exception as e:
  log(pause=str(e));raise



