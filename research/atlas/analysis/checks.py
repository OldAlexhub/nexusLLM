"""Verify receipt identity, comparison endpoints and signed-off analysis boundaries offline."""
from pathlib import Path
import json,csv,sys,gzip,statistics
from traces import replay
from collections import Counter
a=Path(__file__).resolve().parents[1]
host=sys.argv[1] if len(sys.argv)>1 else 'MOHAMEDGAD'
d=a/'results'/host
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def rows(p):
    with p.open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
historical=rows(a.parents[1]/'benchmarks/results/nvnm-phase15/MOHAMEDGAD/trials.csv')
approved={(x['task'],x['digest']) for x in historical if x['routes']==x['exact']=='True' and x['n']=='8'}
counts=Counter()
panel={k:v for k,t,v in read(a/'experiments/panel.json')}
for p in sorted(d.glob('*.json')):
    group=p.name.split('-')[0]
    if group not in ('benchmark','quality','reuse','control','capacity'):continue
    events=read(p)
    assert len(events)==dict(quality=1,capacity=2,benchmark=3,control=3,reuse=3)[group]
    assert len({z['digest'] for z in events})==1
    for z in events:
        r=z['result'];model=read(d/('descriptor-'+z['model']+'.json'))
        assert z['host']==host and z['pin']==model['pins'][0] and z['group']==group
        assert z['exited'] and z['exit']==0 and not z['reason']
        assert r['ids']==events[0]['result']['ids'] and r['prompt_ids']==events[0]['result']['prompt_ids']
        if group=='benchmark' and host=='MOHAMEDGAD':
            assert (z['task'],z['digest']) in approved
            assert r['routes']==events[0]['result']['routes']
        if group=='quality':
            assert z['expected']==panel[z['task']] and z['correct']==(z['answer'].strip().casefold()==z['expected'].casefold())
        if z['mode'] in ('M','L'):
            c=r['cache']
            assert r['restored'] and c['backend_visits']>=c['binding_count']>0 and c['reads']==c['completed']
            assert max(c['peak_committed_bytes'],c['mapped_peak_bytes'])<=z['cap']*2**20
        counts[group]+=1
tr=rows(a/'tables/cache.csv')
assert len(tr)==396
for v in tr:
    ref=next(t for t in tr if t['task']==v['task'] and t['slots']==v['slots'] and t['policy']=='offline')
    assert 0<=int(v['hits'])<=int(ref['hits'])<=int(v['requests'])
assert replay([[0,1],[1,2],[2,3]],1,2,'lru',[99])['hits']==2
try:replay([[0,1]],0,1,'lru',[99])
except ValueError:pass
else:raise AssertionError('oversized group accepted')
print('Verified',host,dict(counts),len(tr),'cache cells. Historical stream check applies to workstation benchmark only.')

