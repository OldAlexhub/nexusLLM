"""Fresh duration study. Request limits for this native build are fixed to 64 followed by 8."""
from trials import *
def launch():
 assert b.large_need and b.model.name.endswith('00001-of-00002.gguf')
 gate(255)
 reference=get('progress')
 assert reference and [len(e['result']['ids']) for e in reference['events']]==[8,16,32]
 e=reference['events'][2]['result']
 t=e['content_ms']
 projected=t[0]/1000+63*(t[-1]-t[0])/31000
 assert 1.15*projected<=780
 b.log(finalProjection=projected,deadline=780,overshoot=180,allowance=255)
 d=run('longSession',[('natural',P['natural'],'')]*20,64,255,'ORDER',worker='extended',until=900)
 for j,ev in enumerate(d['events']):
  n=64 if j==0 else 8
  x=ev['result']
  assert x['limit']==n and x['ids'][:min(32,n)]==e['ids'][:min(32,n)]
  if j>0:assert ev['digest']==get('natural8')['events'][0]['digest']
 status(f"New independent session {d['duration']:.2f}s, {len(d['events'])} frames")


