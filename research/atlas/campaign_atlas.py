"""Bounded campaigns. Long profiles are never started by All."""
from lab import *
import lab
from models import describe,require

def compare_standard(reps=5):
    # Memory demand of unmodified mapping uses the full weight footprint.
    for rep in range(reps):
        trial('control',rep,[base('sparse'),sparse('pipe'),sparse()],'same','Say hello.',8,shuffle=True)
def capacity(budgets=(2048,1024,512,256)):
    path,pin=files_for('qmoe')
    d=describe(path,[pin])
    require(d['adapter']=='three-projection','architecture')
    slot=d['maxSlotBytes']
    for cap in budgets:
        if cap*MB<slot*d['metadata']['expert_used_count'] or cap>8192 or s.reason(snap(),need('qmoe','M',cap,512)):
            fail('capacity-'+str(cap),'outside admitted resource envelope',dict(cap=cap));continue
        # At most eight distinct routed experts per token. One batch can have up to 64.
        trial('capacity',0,[sparse(p,cap,'qmoe') for p in ['lru','decay']],str(cap),'Hi',2,batch=8,wait=6)

def endurance(minutes,seconds=None):
    require(minutes in [15,60,240,480,1440],'duration')
    start=time.monotonic();end=start+60*minutes
    tag=str(time.time_ns());n=0;failures=0;ref=None
    while time.monotonic()<end:
        guard()
        try:
            with scratch() as tmp:
                x=run('dense','A','lru',0,'Reply with just the word blue.',8,512,tmp,wait=1)
                if ref is None:ref=x['digest']
                require(ref==x['digest'],'stability mismatch')
                n+=1
                with (dest/('endurance-'+tag+'.jsonl')).open('a') as f:
                    print(json.dumps({k:x[k] for k in ['at','host','digest','before','after','device','duration','exit','exited']}),file=f)
        except Exception as e:
            failures+=1;fail('endurance',e,dict(minutes=minutes));break
        time.sleep(min(15,max(0,end-time.monotonic())))
    write(dest/('endurance-'+tag+'.json'),dict(minutes=minutes,elapsed=time.monotonic()-start,completed=n,errors=failures,host=HOST,model='dense',mode='A'))

def wait_for_lock(seconds=300):
    start=time.monotonic()
    while time.monotonic()-start<seconds:
        try:
            with exclusive():pass
            if not (home/'PAUSE').exists():return
        except OSError:pass
        time.sleep(2)
    raise RuntimeError('busy')
if __name__=='__main__':
    for name in sys.argv[1:]:
        wait_for_lock()
        with exclusive():
            try:
                dict(benchmark=benchmark,control=compare_standard,capacity=capacity,reuse=reuse)[name]()
            except Exception as e:
                print(name,type(e).__name__,e,flush=True)
                fail(name,e,{})
