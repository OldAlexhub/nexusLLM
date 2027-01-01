"""Reduce host receipts to tidy publication records. No recomputation of model outputs."""
from pathlib import Path
import json,statistics as st,csv,sys,math,os,gzip
from collections import defaultdict
from scipy.stats import t
A=Path(__file__).resolve().parents[1]
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def save(p,v):p.write_text(json.dumps(v,indent=2,ensure_ascii=True,allow_nan=False)+'\n',encoding='utf8')
def write(p,rows):
    if not rows:return
    with p.open('w',encoding='utf8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def summarize(v):
    n=len(v);avg=st.mean(v)
    result=dict(n=n,mean=avg,median=st.median(v),sd=None,low=None,high=None)
    if n>1:
        sd=st.stdev(v);d=t.ppf(.975,n-1)*sd/math.sqrt(n)
        result.update(sd=sd,low=avg-d,high=avg+d)
    return result
def reduce(host):
    folder=A/'results'/host;prefix=A/'tables'/host;prefix.mkdir(exist_ok=True)
    hostdata=read(folder/'host-C.json')
    assert hostdata['host'].upper()==host
    data=[];pairs=[];reuse=[];quality=[];failures=[];groups=defaultdict(list)
    for path in sorted(folder.glob('*.json')):
        if path.name.split('-')[0] not in ['control','benchmark','reuse','quality','capacity','sustain','long']:continue
        obs=read(path);first=obs[0]
        if len(obs)>1:
            assert all(r['digest']==first['digest'] and r['result']['ids']==first['result']['ids'] and r['result']['prompt_ids']==first['result']['prompt_ids'] for r in obs)
            route=[r['result']['routes'] for r in obs if r['result']['routes']]
            if route:assert all(x==route[0] for x in route)
        for x in obs:
            assert x['host']==host and x['exited'] and not x['exit'] and not x.get('reason')
            r=x['result'];c=r['cache'];p=r['prefill'];n=len(r['ids'])
            if x['mode'] in 'ML':
                assert r['restored'] and c['binding_count']>0 and c['reads']==c['completed']
                assert c['peak_committed_bytes']<=x['cap']*2**20
            observed=x['samples']+[x['before'],x['after']]
            vals=dict(file=path.name,group=x['group'],task=x['task'],rep=x['rep'],model=x['model'],mode=x['mode'],policy=x['policy'],state=x['state'],cap=x['cap'],n=n,ctx=x['ctx'],inputTokens=len(r['prompt_ids']),tps=r['decode_tps'],wall=x['duration'],ttft=r['ttft_ms'],prefill=r['prefill_ms'],cpuMs=r['pre_cpu_us']/1000,wsMiB=r['end']['peakWS']/2**20,privateMiB=r['end']['peakPrivate']/2**20,minAvailable=min(z['available'] for z in observed)/2**30,commitGiB=max(z['commit'] for z in observed)/2**30,deviceMB=x['device'].get('read_bytes',0)/1e6,writeMB=x['device'].get('write_bytes',0)/1e6,hits=c.get('hits',0)-p.get('hits',0),lookups=c.get('requests',0)-p.get('requests',0),decodeMB=(c['aligned_read_bytes']-p['aligned_read_bytes'])/n/1e6 if x['mode']=='M' else None,slots=c.get('slots'),slotBytes=c.get('slot_bytes'),payload=r['weight_bytes'],managed=r['managed_bytes'],peakLive=c.get('peak_live'),fingerprint=x['digest'])
            data.append(vals)
            if x['group']=='quality':quality.append(dict(**vals,correct=int(x['correct']),index=x['index'],expected=x['expected'],answer=x['answer']))
            if x['group']=='benchmark':groups[(x['task'],x['rep'])].append(vals)
        if first['group']=='reuse':
            a,b,c=[next(x for x in obs if x['state']==v) for v in ('','save','restore')]
            aa,bb,cc=[z['result'] for z in (a,b,c)]
            delta=aa['prefill_ms']-cc['prefill_ms']-c['validationMs']
            serial=bb['save_ms']+bb['seal_ms']
            reuse.append(dict(ctx=a['ctx'],rep=a['rep'],tokens=len(aa['prompt_ids']),prefix=bb['prefix_tokens'],bytes=bb['state_bytes'],saveMs=serial,restoreMs=cc['restore_ms'],checkMs=c['validationMs'],baseMs=aa['prefill_ms'],warmMs=cc['prefill_ms']+c['validationMs'],netMs=delta,breakEven=math.floor(serial/delta)+1 if delta>0 else None,cpuSaved=100*(1-cc['pre_cpu_us']/aa['pre_cpu_us']),ttftSaved=aa['ttft_ms']-cc['ttft_ms']-c['validationMs'],wallSaved=1000*(a['duration']-c['duration'])-c['validationMs']))
    for (task,rep),rows in groups.items():
        d={x['policy']:x for x in rows};a=d['pipe'];b=d['decay'];l=d['lru']
        assert len(rows)==3 and a['lookups']==b['lookups']
        pairs.append(dict(task=task,rep=rep,lru=a['tps'],decay=b['tps'],mapped=l['tps'],delta=b['tps']-a['tps'],pct=100*(b['tps']/a['tps']-1),logicalPct=100*(1-b['decodeMB']/a['decodeMB']),devicePct=100*(1-b['deviceMB']/a['deviceMB']) if a['deviceMB'] else None,wallDelta=a['wall']-b['wall'],wsDelta=b['wsMiB']-a['wsMiB'],hits=b['hits']))
    if (folder/'failures.jsonl').exists():failures=[json.loads(l) for l in (folder/'failures.jsonl').read_text().splitlines() if l.strip()]
    report=dict(host=host,rows=len(data),pairs={},reuse={},quality={},events=len(failures))
    for task in sorted({r['task'] for r in pairs}):
        part=[x for x in pairs if x['task']==task]
        report['pairs'][task]={k:summarize([x[k] for x in part if x[k]!=None]) for k in list(part[0])[2:] if all(x[k]!=None for x in part)}
    for ctx in sorted({r['ctx'] for r in reuse}):
        part=[x for x in reuse if x['ctx']==ctx]
        report['reuse'][ctx]={k:summarize([x[k] for x in part]) for k in list(part[0])[2:] if all(x[k]!=None for x in part)}
    for model in sorted({r['model'] for r in quality}):
        part=sorted([r for r in quality if r['model']==model],key=lambda x:x['index'])
        secs=0;correct=0;by=0
        for row in part:
            secs+=row['wall'];correct+=row['correct']
            if secs<=120:by+=row['correct']
        report['quality'][model]=dict(n=len(part),correct=correct,seconds=secs,within120=by,rate=3600*correct/secs,secondsPerCorrect=secs/correct if correct else None,medianTTFT=st.median(x['ttft'] for x in part),deviceGB=sum(x['deviceMB'] for x in part)/1000)
    for name,items in [('trials',data),('paired',pairs),('reuse',reuse),('quality',quality)]:write(prefix/(name+'.csv'),items)
    save(prefix/'summary.json',report)
    return report
if __name__=='__main__':
    host=sys.argv[1] if len(sys.argv)>1 else 'MOHAMEDGAD'
    res=reduce(host)
    for category in ['pairs','reuse']:
        for k,v in res[category].items():print(k, {s:round(z['median'],4) for s,z in v.items()})
    print(res['quality'])
