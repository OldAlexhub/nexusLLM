"""Physical projection replay, limited to one token per cell."""
from lab import *
import gzip
def experiment():
    guard()
    t=(P/'build.cmd').read_text()
    t=t.replace(r'%P%\stress.cpp',str(ROOT/'io_lab.cpp')).replace('stress.exe','io_lab.exe')
    script=out/'build-io.cmd';script.write_text(t)
    s.ready(500*MB,6)
    subprocess.run([str(script),str(out),'stress'],check=True)
    path,pin=get_model('sparse')
    meta=json.loads((dest/'descriptor-sparse.json').read_bytes());assert meta['pins']==[pin]
    tr=next(t for t in json.loads(gzip.decompress((ROOT/'experiments/routes.json.gz').read_bytes())) if t['name']=='hello128')
    plan=[]
    for group in tr['groups'][tr['prefill']:tr['prefill']+16]:
        for part in ['up','gate','down']:
            for key in group:
                layer,e=divmod(key,64);a=meta['tensors'][f'blk.{layer}.ffn_{part}_exps.weight']
                n=a['strides'][2];plan.append(f"{a['offset']+e*n} {n}")
    file=out/'read.txt';file.write_text('\n'.join(plan))
    disk,medium,bus=device(path.drive)
    if medium!='SSD':raise RuntimeError('SSD required')
    checks=set()
    for rep in range(5):
        arms=[0,1];random.Random(444+rep).shuffle(arms)
        for arm in arms:
            target=dest/f'issue-{rep}-{arm}.json'
            if target.exists():checks.add(json.loads(target.read_bytes())['result']['sampleCheck']);continue
            x=s.run([out/'io_lab.exe',path,file,arm],disk,80*MB,6,35,.04)
            if x['reason'] or x['exit']:raise RuntimeError(x['reason'] or x['stderr'][-120:])
            x.pop('stderr');r=json.loads(x.pop('stdout'));checks.add(r['sampleCheck'])
            assert len(checks)==1 and r['reads']==384
            x.update(host=HOST,rep=rep,at=utc(),result=r,pin=pin,plan=sha(file),order=arms,executable=sha(out/'io_lab.exe'))
            write(target,x);print(rep,r,flush=True)
if __name__=='__main__':
    from campaign_atlas import wait_for_lock
    s.ready(650*MB,200)
    wait_for_lock()
    with exclusive():experiment()
