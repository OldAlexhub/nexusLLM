"""Publication-only aggregate data for the owner dashboard. No prompt text."""
from reduce import *
def csvrows(path):
    with path.open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
def dashboard():
    data={}
    for hostdir in (A/'tables').iterdir():
        if not (hostdir/'summary.json').exists():continue
        host=hostdir.name;raw=A/'results'/host
        report=read(hostdir/'summary.json');hardware=read(raw/'host-C.json')
        trials=csvrows(hostdir/'trials.csv')
        total=sum(int(m['Capacity']) for m in hardware['ram'])
        names={'dense':'Qwen2.5 0.5B','sparse':'OLMoE','q4':'Qwen3 4B','qmoe':'Qwen3 30B'}
        charts=defaultdict(list);notes={}
        def add(group,title,unit,rows):
            charts[group].append(dict(title=title,unit=unit,rows=list(rows)))
        notes['Inference']='Measured. All compared endpoints in the retained blocks matched full-stream digests.'
        for task,title in [('hello','Greeting'),('confirm','Supplier')]:
            if task not in report['pairs']:continue
            p=report['pairs'][task]
            add('Inference',title+' · median decode',' tok/s',[(label,p[k]['median']) for k,label in [('lru','Direct LRU'),('decay','Decayed frequency'),('mapped','Mapped views')]])
            for key,label,unit in [('deviceMB','Whole-device reads',' MB'),('wsMiB','Peak worker set',' MiB'),('ttft','First token',' ms'),('hits','Decode hits','')]:
                add('Inference',title+' · '+label,unit,[(name,st.median(float(x[key]) for x in trials if x['group']=='benchmark' and x['task']==task and x['policy']==pol)) for pol,name in [('pipe','Direct LRU'),('decay','Decayed frequency'),('lru','Mapped views')]])
        notes['Capacity']='Measured file payload. Eligibility for streaming does not imply successful execution.'
        inventory=read(raw/'models.json') if (raw/'models.json').exists() else []
        for field,label in [('payload','Tensor payload and installed RAM'),('otherWeights','Weights outside the expert pool'),('routed','Eligible expert bytes')]:
            add('Capacity',label,' GiB',([('RAM',total/2**30)] if field=='payload' else [])+[(names[x['model']],x[field]/2**30) for x in inventory if field in x])
        notes['Reuse']='Measured CPU savings exclude external file validation. Windows file cache was uncontrolled.'
        for k,title,unit,div in [('cpuSaved','Prompt CPU time saved','%',1),('bytes','Serialized state',' MiB',2**20),('warmMs','Prepare after restore',' ms',1),('baseMs','Prepare from scratch',' ms',1)]:
            add('Reuse',title,unit,[(str(int(v['prefix']['median']))+' reused',v[k]['median']/div) for ctx,v in report['reuse'].items()])
        notes['Capability']='Measured. Strict 12-token responses and a 120-second cumulative worker budget.'
        for field,label,unit in [('correct','Correct tasks',''),('within120','Correct within 120 worker seconds',''),('seconds','Total worker time',' s'),('medianTTFT','Median first token',' ms'),('deviceGB','Total device reads',' GB')]:
            add('Capability',label,unit,[(names[m],v[field]) for m,v in report['quality'].items()])
        probes=sorted([x for x in trials if x['group']=='capacity'],key=lambda x:(int(x['cap']),x['mode']))
        if probes:
            notes['Qwen3 probes']='Measured. One two-token request per path and budget. No evidence of sustained throughput. Shared lazy loader.'
            for k,label,unit in [('tps','Decode',' tok/s'),('wsMiB','Peak worker set',' MiB'),('privateMiB','Peak private allocation',' MiB'),('deviceMB','Device reads',' MB'),('minAvailable','Minimum available RAM',' GiB'),('slots','Slots','')]:
                add('Qwen3 probes',label,unit,[(' '.join([r['cap'],'MiB','direct' if r['mode']=='M' else 'mapped']),float(r[k])) for r in probes])
        notes['Resources']='Measured medians across benchmark requests. Windows caching, allocator fragmentation and temperature are unavailable separately.'
        points=[x for x in trials if x['group']=='benchmark']
        for k,label,unit in [('minAvailable','Minimum free RAM',' GiB'),('commitGiB','Peak system commit',' GiB'),('privateMiB','Peak private',' MiB'),('peakLive','Maximum pinned group',''),('writeMB','Device writes',' MB'),('prefill','Preparation',' ms')]:
            if points:add('Resources',label,unit,[(name,st.median(float(x[k]) for x in points if x['policy']==pol)) for pol,name in [('pipe','Direct LRU'),('decay','Decay'),('lru','Mapped')]])
        if points:
            records=[r for f in raw.glob('benchmark-*.json') for r in read(f)]
            add('Resources','Peak sampled system CPU','%',[(mode,st.median(max(z['cpu'] for z in r['samples']) for r in records if r['policy']==mode and r['samples'])) for mode in ('pipe','decay','lru')])
        if host=='MOHAMEDGAD':
            notes['Trace replay']='Simulation only. The offline reference uses future information. No speculative reads in the live worker.'
            add('Trace replay','128 tokens · 65 slots · hits','%',[(x['policy'],100*int(x['hits'])/int(x['requests'])) for x in csvrows(A/'tables/cache.csv') if x['task']=='hello128' and x['slots']=='65'])
            for k,title in [('precision','Prediction precision'),('recall','Prediction recall')]:
                add('Trace replay',title,'%',[(x['predictor'],100*float(x[k])) for x in csvrows(A/'tables/predict.csv') if x['task']=='confirm8'])
            notes['History']='Historical Phase 1.5 data. Budgets differ. Device readings include prefill.'
            csvpath=A.parents[1]/'benchmarks/results/nvnm-phase15/MOHAMEDGAD/trials.csv'
            old=csvrows(csvpath)
            for key,label,unit in [('tps','Throughput by pool',' tok/s'),('deviceMiBToken','Device traffic per output',' MiB')]:
                add('History',label,unit,[(cap+' MiB',st.median(float(x[key]) for x in old if x['group']==('frozen' if cap=='256' else 'budget') and x['mode']=='M' and x['cap']==cap)) for cap in ['256','512','1024']])
        data[host]=dict(hardware=hardware['cpu']['Name']+' · '+hardware['disk']['Model']+' · '+hardware['os']['Caption'],charts=charts,notes=notes,completed=report['rows'],events=report['events'])
    save(A/'tables/dashboard.json',data)
if __name__=='__main__':dashboard()
