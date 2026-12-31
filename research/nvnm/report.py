"""Reduce observations only. Modelled estimates are written separately."""
from calibrate import trace
from safety import *
import statistics as st,csv,gzip,math,re
from collections import defaultdict,OrderedDict

def stats(values):
    x=sorted(v for v in values if v is not None)
    if not x:return None
    n=len(x);avg=st.mean(x);sd=st.stdev(x) if n>1 else None
    # two-sided .975 Student t critical values, conservative for larger groups
    t={5:2.777,6:2.571,7:2.447,8:2.365,9:2.307,10:2.263}.get(n,2.229)
    delta=t*sd/math.sqrt(n) if n>=5 else None
    return dict(n=n,mean=avg,median=st.median(x),sd=sd,min=x[0],max=x[-1],
        p95=x[math.ceil(n*.95)-1] if n>=20 else None,
        ci95=[avg-delta,avg+delta] if delta is not None else None)
def ratio(a,b):
    return a/b if a is not None and b else None
def simulation():
    ids=[layer*64+i for token,layer,*sel in trace() for i in sel]
    for size in [2,4,8,12,16,20,24,28,32,40,48,64,80,96,128]:
        for cap in [.5,1,2,4,8,12,16,20,24]:
            slots=int(1024*cap/size)
            queue=OrderedDict();miss=0
            for i in ids:
                if i in queue:queue.move_to_end(i)
                else:
                    miss+=1;queue[i]=1
                    if len(queue)>slots:queue.popitem(last=False)
            yield dict(simulatedGiB=size,cacheGiB=cap,expertSlots=slots,hitRate=1-miss/len(ids),
                reads=miss,logicalGiBPerToken=miss*size/1024/(len(ids)/128))
def csvfile(path,rows):
    with path.open('w',newline='',encoding='utf8') as f:
        if rows:
            writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)
def measures(row):
    j=row['config'];r=row['result'];cache=r['cache'];p=r['prefill']
    d=row['device'];n=j['n'];end=r['end'];peak=cache.get('peak_committed_bytes')
    s=[row['before'],*row['samples'],row['after']]
    eligible=cache.get('useful_bytes')
    return dict(tps=r['decode_tps'],ttft=r['ttft_ms'],load=r['load_ms'],prefill=r['prefill_ms'],
        promptTps=1000*len(r['prompt_ids'])/r['prefill_ms'],total=r['total_ms'],interP50=(r['inter_ms'] or {}).get('p50'),
        interP95=(r['inter_ms'] or {}).get('p95'),weightBytes=r['weight_bytes'],params=r['params'],
        peakWS=end['peakWS'],peakPrivate=end['peakPrivate'],faults=end['faults'],cpuMs=end['cpu_us']/1000,
        minAvailable=min(v['available'] for v in s),peakCommit=max(v['commit'] for v in s),peakSystemUsed=max(v['physical']-v['available'] for v in s),
        deviceReadPerToken=ratio(d.get('read_bytes'),n),deviceWritePerToken=ratio(d.get('write_bytes'),n),
        deviceRequestsPerToken=ratio(d.get('read_count'),n),deviceWritePerSecond=ratio(d.get('write_bytes'),row['duration']),
        activeDecodeBytes=(eligible-p.get('useful_bytes',0))/n if eligible else None,
        readsPerToken=(cache['reads']-p['reads'])/n if cache else None,
        requestedPerToken=(cache['aligned_read_bytes']-p['aligned_read_bytes'])/n if cache else None,
        amplification=ratio(cache.get('aligned_read_bytes'),cache.get('payload_bytes')),
        cacheEfficiency=ratio(cache.get('hit_bytes'),eligible),hits=ratio(cache.get('hits'),cache.get('requests')),
        evictions=cache.get('evictions'),peakCache=peak,bounce=cache.get('bounce_bytes'),
        prefetchPrecision=ratio(cache.get('used_prefetch_bytes'),cache.get('prefetch_bytes')),
        prefetchCoverage=ratio(cache.get('used_prefetch_bytes'),cache.get('payload_bytes')),
        waitMs=cache.get('wait_ms' if j['depth'] else 'read_ms'),copyMs=cache.get('copy_ms'),
        expansionManaged=ratio(r['managed_bytes'],j['cap']*MB) if r['managed_bytes'] else None,
        peakProcessRatio=ratio(r['weight_bytes'],end['peakWS']),jitterMedian=st.median(row['jitterMs']) if row['jitterMs'] else None)
def grouped(pairs):
    groups=defaultdict(list)
    for key,data in pairs:groups[key].append(data)
    return {key:{k:stats([r.get(k) for r in records]) for k in records[0]} for key,records in groups.items()}
def generate(out,verify=False):
    raw=[json.loads(f.read_bytes()) for pattern in ['run-*','cal-*','failed-*'] for f in sorted(out.glob(pattern+'.json'))]
    raw.sort(key=lambda r:r['when'])
    meta=json.loads((home/'inventory.json').read_bytes())
    if any(x['host']!=meta['host'] for x in raw):raise ValueError('mixed hosts')
    manifests={p.stem[9:]:json.loads(p.read_bytes()) for p in out.glob('manifest-*.json')}
    runs=[x for x in raw if 'config' in x and 'result' in x and not x.get('reason')]
    cal=[x for x in raw if 'job' in x and 'result' in x]
    failures=[dict(at=x['when'],reason=x.get('reason') or x.get('error'),config=x.get('config',x.get('job'))) for x in raw if x.get('reason') or x.get('error')]
    refs=defaultdict(list)
    for x in runs:
        j=x['config'];r=x['result']
        if x['manifest'] not in manifests or not x['exited'] or len(r['ids'])!=j['n']:raise ValueError('incomplete run')
        if r['cache'].get('peak_committed_bytes',0)>j['cap']*MB:raise ValueError('budget exceeded')
        k=tuple(j[z] for z in ('model','task','n','threads','ctx','batch'))+(x['manifest'],)
        refs[k].append(x)
    checks=[]
    # The original E4 CLI kept the full NXLG outside git. Re-validate if still present.
    source='2026-11-29T23-25-20-539Z-e4-stream-smoke'
    archived=Path('.nxllm-dev/stream-validation')/source/'upstream.nxlg'
    upstream=[]
    if archived.is_file():
        from inference import models,compare,prompt
        old=json.loads((Path('benchmarks/results')/(source+'.json')).read_bytes())
        if old['modelSha256']!=models['sparse'][1] or old['promptSha256']!=hashlib.sha256(prompt('sparse','Say hello.').encode()).hexdigest():
            raise ValueError('archived model or prompt changed')
        for path in out.glob('ref-sparse-8-4-*-32-hello-*.nxlg'):
            ref=json.loads(path.with_suffix('.json').read_bytes())
            if ref['digest']!=sha(path):raise ValueError('reference changed')
            upstream.append(dict(archive=source,sha256=sha(archived),current=ref['id'],currentCtx=ref['config']['ctx'],
                originalCtx=4096,comparison=compare(archived,path,8),matchingRuns=[x['id'] for x in runs if x['digest']==ref['digest'] and ref['digest']==sha(archived)]))
    for key,rows in refs.items():
        order=lambda x:(x['config']['mode']!='A',x['config']['policy']=='repack',x['config']['mode']!='C')
        ref=min(rows,key=order)
        for x in rows:
            if x==ref:continue
            a=x['result'];b=ref['result']
            if a['prompt_ids']!=b['prompt_ids']:raise ValueError('prompt differs')
            checks.append(dict(id=x['id'],ref=ref['id'],referenceMode=ref['config']['mode'],model=key[0],group=x['config']['group'],
                exact=x['digest']==ref['digest'],tokens=a['ids']==b['ids'],routes=a['routes']==b['routes'] if a['routes'] and b['routes'] else None))
    print('completed',len(cal),len(runs),'stopped',len(failures),'byte identical',sum(c['exact'] for c in checks),'of',len(checks))
    if verify:
        if not checks or any(not c['exact'] for c in checks if c['group']=='primary'):raise ValueError('missing or failed primary comparisons')
        return
    folder=out/'report';folder.mkdir(exist_ok=True)
    def labrow(x):
        r=x['result'];d=x['observation']['device']
        return {**{k:r.get(k) for k in ['MBps','ms','nsPerHop','cpuMs','iops','hits','evictions','aligned_read_bytes','peak_committed_bytes']},
            **{k:r.get('latencyMs',{}).get(k) for k in ['p50','p95','p99']},'deviceRead':d.get('read_bytes'),'deviceWrite':d.get('write_bytes')}
    lab=grouped((' '.join(map(str,x['job'])),labrow(x)) for x in cal)
    def name(j):
        return ' '.join(str(j[k]) for k in ['group','model','mode','policy','cap','depth','threads','ctx','batch','n','task'])
    groups=grouped((name(x['config']),measures(x)) for x in runs)
    def median(d,k):return (d.get(k) or {}).get('median')
    def get(pattern,k):return next((median(v,k) for key,v in lab.items() if key.startswith(pattern)),None)
    S=get('io fixture.bin direct 1048576 4 sequential 1024','MBps')
    estimates=[]
    for label,d in groups.items():
        if not label.startswith('primary'):continue
        baseline=next((median(v,'tps') for k,v in groups.items() if k.startswith('primary '+label.split()[1]+' A ')),None)
        io=ratio(S*1e6 if S else None,median(d,'deviceReadPerToken'))
        predicted=min(io,baseline) if io and baseline else None
        wr=median(d,'deviceWritePerSecond')
        estimates.append(dict(group=label,ioCeiling=io,computeProxy=baseline,overlapProxy=predicted,
            errorFraction=predicted/median(d,'tps')-1 if predicted else None,
            projectedSystemHostWriteGiB={str(h):wr*h*3600/GB for h in [1,8,24,720]} if wr is not None else None))
    quality={}
    for model in ('dense','sparse'):
        q=[x for x in runs if x['config']['model']==model and 'assessment' in x]
        if q:
            seconds=sum(x['duration'] for x in q);passed=sum(x['assessment']['correct'] for x in q)
            quality[model]=dict(n=len(q),correct=passed,seconds=seconds,correctPerHour=passed*3600/seconds,
                cases=[dict(id=x['config']['task'],ok=x['assessment']['correct'],ms=x['result']['total_ms']) for x in q])
    trialRows=[dict(id=x['id'],at=x['when'],trial=x['trial'],**x['config'],**measures(x)) for x in runs]
    compact=[{k:t[k] for k in ('id','at','group','mode','model','cap','tps','ttft','hits','peakCache','deviceReadPerToken','deviceWritePerToken','evictions','waitMs','weightBytes','total','peakWS','peakPrivate','n')} for t in trialRows]
    study=dict(archivedUpstream=upstream,hardware=meta,groups=groups,quality=quality,checks=checks,failures=failures,
        deviceMBps=S,estimates=estimates,history=compact,calibrations=len(cal),
        ramMBps=get('ram 67108864 4 read','MBps'),storageLatency=get('io fixture.bin direct 4096 1 random','p50'))
    # Compare only assignments completed on both sides. Include startup and shutdown.
    common=set.intersection(*[{x['id'] for x in q['cases']} for q in quality.values()]) if len(quality)==2 else set()
    study['pairedQuality']={}
    if common:
        for model in quality:
            paired=[x for x in runs if x['config']['model']==model and x['config']['task'] in common and 'assessment' in x]
            seconds=sum(x['duration'] for x in paired)
            count=sum(x['assessment']['correct'] for x in paired)
            study['pairedQuality'][model]=dict(ids=sorted(common),n=len(paired),correct=count,
                seconds=seconds,correctPerHour=3600*count/seconds)
    study['calibrationFingerprint']={p.name:sha(p) for p in [home/'fixture.bin',home/'trace.txt',home/'calibrate.exe',here/'native/calibrate.cpp'] if cal and p.is_file()}
    probes=[json.loads(f.read_bytes()) for f in sorted(out.glob('probe-*.json'))]
    study['responsiveness']=[{k:r[k] for k in ('mode','trial','median','p95','reason') if k in r} for r in probes]
    pilot={}
    if out.name=='phase1':
        for f in (home/'smoke').glob('*.json'):
            if re.fullmatch('(dense|sparse)[ABCDEF]',f.stem):pilot[f.stem]=json.loads(f.read_bytes())
    encoded=json.dumps(dict(manifests=manifests,experiments=raw,probes=probes,pilot=pilot),allow_nan=False).encode()
    if re.search(rb'[a-zA-Z]:[\\/]+Users[\\/]',encoded):raise ValueError('host path in records')
    (folder/'raw.json.gz').write_bytes(gzip.compress(encoded,mtime=0))
    write(folder/'study.json',study);write(folder/'calibration.json',lab)
    csvfile(folder/'simulation.csv',list(simulation()));csvfile(folder/'trials.csv',trialRows)
    bars=[(k.split()[1]+' '+k.split()[2],median(x,'tps')) for k,x in groups.items() if k.startswith('primary ')]
    svg=['<svg xmlns="http://www.w3.org/2000/svg" width="740" height="470"><rect width="100%" height="100%" fill="#101f27"/><g fill="white" font-family="sans-serif"><text x="20" y="28">Median decode, tokens/s · primary trials</text>']
    for i,(name,tps) in enumerate(bars):
        y=60+i*32;w=495*tps/max(v for _,v in bars)
        svg.append(f'<text x="20" y="{y}">{name}</text><rect x="118" y="{y-14}" width="{w}" height="16" fill="#56d4ba"/><text x="{130+w}" y="{y}">{tps:.2f}</text>')
    (folder/'throughput.svg').write_text(''.join(svg)+'</g></svg>',encoding='utf8')
    write(home/'study.json',study)
if __name__=='__main__':generate(home/'phase1')
