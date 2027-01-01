"""Pinned-set simulation, trace-derived measurements only. No model executions here."""
import csv,gzip,json,statistics as st, time
from pathlib import Path
from collections import defaultdict,deque,Counter
A=Path(__file__).resolve().parents[1]
base=A.parents[1]/'benchmarks/results/nvnm-phase15/MOHAMEDGAD'
def table(filename,rows):
    with (A/'tables'/filename).open('w',newline='',encoding='utf8') as f:
        w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
def inputs():
    raw=json.loads(gzip.decompress((base/'raw.json.gz').read_bytes()))
    with (base/'trials.csv').open() as f: verified={r['id'] for r in csv.DictReader(f) if r['exact']==r['routes']=='True'}
    for k,v in sorted(raw.items()):
        if not k.startswith('trial-') or not v.get('result') or v['rep']:continue
        j=v['config']
        if j['mode']!='M' or j['cap']!=256 or j['group'] not in ('language','length','frozen','holdout'):continue
        r=v['result']
        assert v['id'] in verified and r['cache']['slots']==65
        routes=[tuple(sorted(set(i*64+e for e in es))) for i,*es in r['routes']]
        assert all(0<=x<1024 and x//64==i%16 for i,group in enumerate(routes) for x in group)
        yield j['task']+str(j['n']),routes,len(routes)-j['n']*16,r['cache']['hits']-r['prefill']['hits']
def replay(routes,prefix,slots,policy,costs):
    # next-use data are accessible only to the offline comparator.
    future=defaultdict(deque)
    if policy=='offline':
        for i,group in enumerate(routes):
            for x in group:future[x].append(i)
    ages={};freq=Counter();last={};gap={};layer=Counter();hits=evict=clock=avoided=total=0
    for i,group in enumerate(routes):
        if len(group)>slots:raise ValueError('live group exceeds slots')
        if policy in ('decay','hybrid','adaptive','cost') and i%16==0:
            freq=Counter({x:n*7//8 for x,n in freq.items() if n>=2})
        pinned=set(group)
        def rank(x):
            age=ages[x];l=x//64;f=freq[x]
            if policy=='offline':return (-(future[x][0] if future[x] else 10**7),age)
            if policy=='lru':return (age,)
            if policy=='slru':return (f>=64,age)
            if policy=='layer':return (-layer[l],age)
            if policy=='adaptive':return (f/(1+layer[l]),age)
            if policy=='reuse':return (-(gap.get(x,1000)+i-last[x]),age)
            if policy=='cost':return (f*costs[l],age)
            if policy=='hybrid':return (f*4-(i-last[x]),age)
            if policy=='bypass':return (f>=64,f if f>=64 else 0,age)
            return (f,age)
        for x in group:
            if policy=='offline':future[x].popleft()
            freq[x]+=32
            if x in last:gap[x]=i-last[x]
            last[x]=i
        if i>=prefix:total+=sum(costs[x//64] for x in group)
        for x in group:
            if x in ages:
                clock+=1;ages[x]=clock
                if i>=prefix:hits+=1;avoided+=costs[x//64]
        missing=[x for x in group if x not in ages]
        count=max(0,len(ages)+len(missing)-slots)
        if count:
            victims=sorted((x for x in ages if x not in pinned),key=rank)[:count]
            for v in victims:del ages[v];layer[v//64]-=1
            if i>=prefix:evict+=count
        for x in missing:
            clock+=1;ages[x]=clock;layer[x//64]+=1
        assert len(ages)<=slots and pinned<=ages.keys()
    return dict(hits=hits,requests=sum(map(len,routes[prefix:])),evictions=evict,alignedSaved=avoided,alignedDemand=total-avoided)

def predict(routes,prefix,kind,costs):
    # Predict a new layer from the prior token or the just-completed layer.
    prev={};counts=defaultdict(Counter);edges=defaultdict(Counter)
    predicted=good=asked=waste=use=0
    begin=time.process_time_ns()
    for i,group in enumerate(routes):
        layer=i%16
        src=routes[i-1] if layer and i else ()
        if kind=='last':guess=prev.get(layer,())[:2]
        elif kind=='frequency':guess=[x for x,_ in counts[layer].most_common(2)]
        else:
            score=Counter()
            for x in src:score.update(edges[x])
            guess=[x for x,_ in score.most_common(2)]
        if i>=prefix:
            actual=set(group);hit=len(actual.intersection(guess))
            good+=hit;asked+=len(group);predicted+=len(guess)
            waste+=costs[layer]*(len(guess)-hit);use+=costs[layer]*hit
        prev[layer]=group;counts[layer].update(group)
        if kind=='conditional':
            for x in src:edges[x].update(group)
    elapsed=(time.process_time_ns()-begin)/1e6
    return dict(predictor=kind,issued=predicted,correct=good,requests=asked,precision=good/max(predicted,1),recall=good/asked,wastedBytes=waste,usefulBytes=use,simulationCPUms=elapsed)
def main():
    # Measured OLMoE offsets, including sector prefixes. Cross-check full decode bytes.
    m=json.loads((A/'results/MOHAMEDGAD/descriptor-sparse.json').read_bytes())
    assert m['architecture']=='olmoe' and m['metadata']['expert_count']==64
    costs=Counter()
    for name,t in m['tensors'].items():
        if '_exps.weight' in name:costs[int(name.split('.')[1])]+=((t['bytes']//64+t['offset']%512+511)//512)*512
    assert sum(costs.values())*8==487784448
    rows=[];pred=[];local=[];saved=[]
    for name,routes,start,actual in inputs():
        saved.append(dict(name=name,prefill=start,groups=routes))
        for cap in [65,131,262]:
            for pol in ['lru','lfu','slru','layer','adaptive','decay','bypass','reuse','cost','hybrid','offline']:
                x=replay(routes,start,cap,pol,costs)
                if cap==65 and pol=='lru':assert actual==x['hits']
                rows.append(dict(task=name,slots=cap,policy=pol,**x))
        for kind in ['last','frequency','conditional']:
            pred.append(dict(task=name,**predict(routes,start,kind,costs)))
        last={};dist=defaultdict(list)
        for i,g in enumerate(routes):
            for x in g:
                if x in last and i>=start:
                    dist[i%16].append(len(set().union(*routes[last[x]+1:i])))
                last[x]=i
        for l in range(16):
            part=routes[start+l::16]
            freq=Counter(x for g in part for x in g)
            local.append(dict(task=name,layer=l,unitBytes=costs[l],medianDistinctBetween=st.median(dist[l]) if dist[l] else None,top8Share=sum(n for _,n in freq.most_common(8))/sum(freq.values()),previousTokenHits=sum(len(set(x)&set(y)) for x,y in zip(part,part[1:]))))
    table('cache.csv',rows);table('predict.csv',pred);table('locality.csv',local)
    with (A/'experiments/routes.json.gz').open('wb') as f:f.write(gzip.compress(json.dumps(saved).encode(),mtime=0))
    print('Task streams',len(saved),'policy rows',len(rows))
if __name__=='__main__':main()


