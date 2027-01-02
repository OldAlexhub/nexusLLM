import json,time,sys
from bench import run,panel,here,raw,log,tiny,s,lab
from monitor import check
def signature(a):
 return [(e['result']['prompt_ids'],e['result']['ids']) for e in a['events']]
def stages(done):
 if 'big' in sys.argv and not tiny:
  import large
  large.stage()
  tasks=[('sum','2+2? Only the digit.','4'),('logic','Kim is older than Sam. Ali is older than Kim. Who is youngest? One name only.','Sam')]
  for i,item in enumerate(tasks):
   refs=[]
   for m in ('L','M'):
    tag=f'BF16-{i}{m}'
    a=done(tag) or run(tag,[item],mode=m,batch=4,cap=512,tokens=6,worker='probe' if m=='L' else 'paced')
    result=a['events'][0]['result']
    routes=result['routes']
    manifest=json.loads((here/'candidate.json').read_bytes())
    assert result['managed_bytes']==manifest['total']-manifest['shared']
    assert {x[0] for x in routes}==set(range(48)) and all(len(x)>1 and (len(x)-1)%8==0 for x in routes)
    assert {manifest['tensors'][f'blk.{x[0]}.ffn_gate_exps.weight']['shard'] for x in routes}=={0,1}
    large.status(f"{tag} {a['duration']:.2f}s, IDs {result['ids']}, exact {a['events'][0]['correct']}, all layers. See raw/{tag}*.json")
    log(shardEvidence=tag,layers=48,correct=a['events'][0]['correct'],visits=result['cache']['backend_visits'])
    if refs and signature(a)!=refs:raise RuntimeError('BF16 validation')
    refs=signature(a)
 if 'probe' in sys.argv:
  tag='probe-'+('small' if tiny else 'qwen')
  a=done(tag) or run(tag,[panel[0]],mode='L',worker='probe')
  b=done('control-'+tag) or run('control-'+tag,[panel[0]],mode='L')
  if signature(a)!=signature(b) or a['events'][0]['digest']!=b['events'][0]['digest']:raise RuntimeError('instrumentation mismatch')
  for k in ('loaded','prefilled','end'):
   x=a['events'][0]['result'][k]['residency']
   assert sum(x[j] for j in ['private','images','mapped','unknown'])==x['total'] and x['ggufSubset']<=x['mapped']
 if 'ablate' in sys.argv and tiny:
  ref=done('control-probe-small')
  if not ref:raise RuntimeError('probe first')
  for m in ['lru','decay','lfu','adaptive','cost','layer','hybrid']:
   tag='policy-'+m
   opts=dict(worker='adaptive',method=m) if m not in ['lru','decay'] else dict(policy=m)
   a=done(tag,3) or run(tag,[panel[0],panel[1],panel[0]],mode='L',session=True,**opts)
   if signature(a)[0]!=signature(ref)[0] or signature(a)[2]!=signature(ref)[0]:raise RuntimeError('repeat mismatch')
  for batch in [16,32,64]:
   tag=f'batch-{batch}'
   if not done(tag):run(tag,[panel[0]],mode='L',cap=512,batch=batch,session=True)
 if 'endure' in sys.argv and tiny:
  ref=done('policy-decay',3)
  if not ref:raise RuntimeError('isolation control missing')
  for sec in [900,3600]:
   tag=f'endurance-{sec}'
   tag='paced-'+tag
   existing=any(x.get('complete')==tag for x in map(json.loads,(here/'io.jsonl').read_bytes().splitlines()))
   if existing:continue
   a=run(tag,[panel[0],panel[1],panel[0]]*170,mode='L',session=True,until=sec,pace=8)
   if a['duration']<sec or signature(a)!=(signature(ref)*170)[:len(a['events'])]:raise RuntimeError('endurance duration or drift')
   log(complete=tag,duration=a['duration'],requests=len(a['events']))
 if 'diagnostic' in sys.argv and tiny:
  for key,q,y in json.loads((here/'quality.json').read_bytes()):
   if not key.endswith('-0'):continue
   tag='diagnostic-'+key
   if not done(tag):
    run(tag,[(key,q+'\nEnd with a line containing FINAL: followed by only the answer.',y)],mode='L',batch=64,cap=512,tokens=160)

 if 'numeric' in sys.argv and tiny:
  import struct,array,math
  def values(tag):
   p=here/(tag+'.nxlg')
   f=p.read_bytes();magic,width=struct.unpack_from('<4sI',f)
   assert magic==b'NXLG'
   r=done(tag)['events'][0]
   assert s.sha(p)==r['digest'] and len(f)==8+len(r['result']['ids'])*(width+1)*4
   for j,tok in enumerate(r['result']['ids']):
    off=8+j*(width+1)*4
    assert struct.unpack_from('<i',f,off)[0]==tok
    yield array.array('f',f[off+4:off+4+width*4])
  for name,m,policy in [('stock','A','lru'),('callback','A','router'),('mapped','L','decay')]:
   tag='numeric-'+name
   a=done(tag) or run(tag,[panel[0]],mode=m,policy=policy,cap=0 if m=='A' else 256)
   if name=='stock':ref=a;continue
   if signature(ref)!=signature(a):raise RuntimeError('ID mismatch')
   err=[]
   for x,y in zip(values('numeric-stock'),values(tag)):
    assert len(x)==len(y)
    delta=[abs(i-j) for i,j in zip(x,y)]
    assert all(math.isfinite(u) for u in delta)
    err.append(dict(maxAbs=max(delta),meanAbs=sum(delta)/len(delta),different=sum(v!=0 for v in delta),width=len(delta)))
   s.write(here/(tag+'.json'),err)

 if 'verifybytes' in sys.argv and tiny:
  for j in (0,4):
   for variant in ('swapcpu','checker'):
    key=f'confirm{j}-{variant}'
    a=done(key) or run(key,[panel[j]],mode='L' if variant=='checker' else 'A',worker=variant,cap=256 if variant=='checker' else 0,policy='decay' if variant=='checker' else 'router')
    result=a['events'][0]['result']
    if variant=='checker':assert result['cache']['checked_bytes']>=result['cache']['useful_bytes']>0
    log(control=key,stockMatch=a['events'][0]['digest']==done(f'pair{j}A')['events'][0]['digest'],atlasMatch=a['events'][0]['digest']==done(f'pair{j}L')['events'][0]['digest'])
 if any(arg in sys.argv for arg in ['kernels','live']) and tiny:
  from monitor import state,G
  for line in (here/'live.sha256').read_text().splitlines():
   digest,name=line.split()
   if s.sha(here/name)!=digest:raise RuntimeError('changed after freeze '+name)
  def one(tag,i,mode,worker,batch=8,observe=True):
   return done(tag) or run(tag,[panel[i]],mode=mode,worker=worker,batch=batch,cap=0 if mode=='A' else 256,policy=('router' if observe else 'lru') if mode=='A' else 'decay')
  if 'kernels' in sys.argv:
   for i in (0,4):
    one(f'kernel-{i}-original',i,'A',None)
    for role in ['stockplainON','stockhookON','boundhookON','stockplainOFF','stockhookOFF','boundhookOFF']:
     one(f'kernel-{i}-{role}',i,'A' if role.startswith('stock') else 'L',role)
   for i in range(5):
    for batch in (8,64):
     for m in ('AL' if i%2==0 else 'LA'):
      one(f'speed-{i}-{batch}-{m}',i,m,None if m=='A' else 'boundhookON',batch,False)
  if 'live' in sys.argv:
   if s.dev(0)['read_bytes']-json.loads(state.read_bytes())['origin']['read_bytes']>(1020-280)*G:raise RuntimeError('insufficient live allowance')
   for i,arms in enumerate(json.loads((here/'live-plan.json').read_bytes())):
    ref=one(f'live-{i}-reference',i,'A',None,32)['events'][0]
    for arm in arms:
     ev=one(f'live-{i}-{arm}',i,'M','live',32)['events'][0]
     c=ev['result']['cache']
     assert c['forecastMode']==arm and c['forecastUsefulBytes']<=c['forecastBytes']<=c['aligned_read_bytes']
     assert c['reads']==c['completed'] and c['peak_committed_bytes']<=256*2**20
     assert (arm=='off')==(c['forecastBytes']==0)
     log(trial=f'live-{i}-{arm}',digest=ev['digest']==ref['digest'],ids=ev['result']['ids']==ref['result']['ids'],routes=ev['result']['routes']==ref['result']['routes'])

