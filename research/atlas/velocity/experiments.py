from trials import *
def do(stage):
 s=('sum','2+2? Only the digit.','4')
 aged=('logic','Kim is older than Sam. Ali is older than Kim. Who is youngest? One name only.','Sam')
 if stage in ['order','wave']:
  d=run('wave' if stage=='wave' else 'demand',[s],6,50,'ORDER',worker='wave' if stage=='wave' else 'advanced')
  cmp=compare(d['events'][0],old('wide-0')['events'][0]);b.log(demand=cmp)
  assert all(cmp.values())
 elif stage=='cpu':
  assert b.tiny
  def single(tag,idx,m,role,t=4):
   if get(tag):return get(tag)
   gate(6);os.environ['VEL_THREADS']=str(t)
   return b.run(tag,[b.panel[idx]],mode=m,worker=role,batch=8,cap=0 if m=='A' else 256,policy='router' if m=='A' else 'decay')
  for idx in [0,4]:
   ref=single(f'arithmetic-{idx}-stock',idx,'A',None)
   for role in ['stockplainOFF','boundhookON','boundhookOFF']:
    x=single(f'arithmetic-{idx}-{role}',idx,'A' if role.startswith('stock') else 'L',role)
    b.log(kernel=role,item=idx,match=compare(x['events'][0],ref['events'][0]))
  rng=random.Random(912)
  for n in rng.sample([1,2,4],3):
   run('threads'+str(n),b.panel[:5],12,8,threads=n)
  for i in range(10):
   idx=i%5
   for m in rng.sample('AL',2):single(f'paired-{i}-{m}',idx,m,None if m=='A' else 'boundhookON')
   if i%3==0:status('Completed matched pair '+str(i))
 elif stage=='lookup':
  q=('repeat','Copy this sequence exactly and say nothing else: red blue green red blue green red blue green red blue green red blue green.','red blue green red blue green red blue green red blue green red blue green.')
  for i,item in enumerate([q,('natural',P['natural'],'')]):
   a={}
   for arm in (['off','on'] if i==0 else ['on','off']):
    a[arm]=run(f'lookup-{i}-{arm}',[item],24,30,'LOOKUP' if arm=='on' else '',worker='advanced')
   b.log(lookup=i,match=compare(a['on']['events'][0],a['off']['events'][0]))
 elif stage=='quality':
  assert not b.large_need
  for i,item in enumerate(P['tasks']):
   tag=f'grade-{b.family}-{i}'
   if not get(tag):
    gate(12 if b.tiny else 45)
    run(tag,[item],192 if i==13 else 48,12 if b.tiny else 45,batch=64)
 elif stage=='progress':
  n=int(sys.argv[2]);assert n in (300,900,1800,3600)
  os.environ['VEL_PROGRESS']='1'
  base=get('natural8')
  gb=math.ceil((n+180)*base['device']['read_bytes']/base['duration']/G*1.16)
  gate(gb)
  d=run('progress',[('natural',P['natural'],'')]*64,64,gb,'ORDER',worker='wave',until=n)
  for j,e in enumerate(d['events']):
   assert e['result']['ids'][:8]==base['events'][0]['result']['ids']
   if j in (1,2,3):
    prev=d['events'][j-1]['result']['ids'];assert e['result']['ids'][:len(prev)]==prev
  status(f"Progress wall {d['duration']:.2f} seconds, {len(d['events'])} requests")
 elif stage=='repeat':
  r=run('ageDemand',[aged],6,53,'ORDER',worker='advanced')
  cmp=compare(r['events'][0],old('wide-1')['events'][0]);b.log(age=cmp);assert all(cmp.values())
 elif stage=='long':
  n=int(sys.argv[2]);assert n in [16,32,64,128,256]
  prev=get('natural8' if n==16 else 'natural'+str(n//2))
  assert prev and not prev['events'][0]['result'].get('stop')
  sec=prev['duration'];cap=prev['tokens']
  x=prev['events'][0]['result'];sample=x['content_ms']
  predicted=(sample[0]+(n-1)*statistics.mean(a-bb for a,bb in zip(sample[1:],sample)))/1000
  projected=math.ceil(1.2*prev['device']['read_bytes']*predicted/sec/G)
  b.log(stageLength=n,predictedSec=predicted,projected=projected)
  if predicted*1.1>780:raise RuntimeError('projected time')
  d=run('natural'+str(n),[('natural',P['natural'],'')],n,projected)
  r=d['events'][0]['result']
  assert r['ids'][:cap]==x['ids']
 elif stage=='endure':
  n=int(sys.argv[2]);assert n in [300,900,1800,3600]
  base=get('natural8')
  gb=math.ceil((n+base['duration'])*base['device']['read_bytes']/base['duration']/G*1.12)
  gate(gb)
  d=run('saturated'+str(n),[('natural',P['natural'],'')]*64,8,gb,until=n)
  assert all(x['digest']==base['events'][0]['digest'] for x in d['events'])
 elif stage=='extended':
  import final_stage
  final_stage.launch()
 elif stage=='pilot':
  import controller
  controller.pilot()
 elif stage=='precision':
  import precision
  precision.screen()
 else:raise ValueError(stage)





