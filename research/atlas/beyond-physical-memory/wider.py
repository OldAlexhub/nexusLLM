import json,time,sys
import bench as b
from monitor import check,G,state
def gate_quality():
 rows=[json.loads(p.read_bytes())['device']['read_bytes'] for p in sorted(b.raw.glob('eval-qmoe-*.json'),key=lambda p:p.stat().st_mtime)]
 if len(rows)>=10:
  available=(1020-64)*G-(b.s.dev(0)['read_bytes']-json.loads(state.read_bytes())['origin']['read_bytes'])
  if sum(rows[-10:])*(110-len(rows))/10>available:raise RuntimeError('quality projected reads')
def wider(done):
 import large
 if b.tiny:raise ValueError('Qwen only')
 need=3107774464+2816*b.s.MB
 for i in range(30):
  check('wide-admission')
  reason=b.s.reason(b.s.snap(),need)
  if reason:raise RuntimeError(reason)
  time.sleep(1)
 large.stage()
 b.large_need=need
 for i,item in enumerate([('sum','2+2? Only the digit.','4'),('logic','Kim is older than Sam. Ali is older than Kim. Who is youngest? One name only.','Sam')]):
  tag=f'wide-{i}'
  a=done(tag) or b.run(tag,[item],mode='L',batch=32,cap=1280,tokens=6,worker='probe')
  ref=done(f'BF16-{i}L')['events'][0];x=a['events'][0]
  assert x['result']['prompt_ids']==ref['result']['prompt_ids'] and x['result']['cache']['slots']>=128
  assert set(z[0] for z in x['result']['routes'])==set(range(48))
  b.log(wide=tag,tokenMatch=x['result']['ids']==ref['result']['ids'],logitMatch=x['digest']==ref['digest'])
  large.status(f"{tag} {a['duration']:.2f}s exact answer {x['correct']} token match {x['result']['ids']==ref['result']['ids']} logits {x['digest']==ref['digest']}")

