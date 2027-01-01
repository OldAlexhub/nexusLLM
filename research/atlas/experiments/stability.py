"""Real elapsed time with discontinuous probes. No artificial clock or accelerated loops."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from campaign_atlas import *
def test(minutes):
    if minutes not in [15,60,240,480,1440]:raise ValueError('profile')
    start=time.monotonic();end=start+minutes*60
    tag=str(time.time_ns());n=0;ref=None;lost=0
    while time.monotonic()<end:
        guard()
        try:
            with exclusive(),scratch() as tmp:
                x=run('dense','A','lru',0,'Reply with just the word blue.',8,512,tmp,wait=1)
                if ref is None:ref=x['digest']
                require(ref==x['digest'],'stability mismatch')
                n+=1
                with (dest/('stability-'+tag+'.jsonl')).open('a') as f:
                    print(json.dumps({k:x[k] for k in ['at','host','digest','before','after','device','duration','exit','exited']}),file=f)
        except OSError as e:
            if e.errno not in [13,36]:raise
            lost+=1
        except Exception as e:
            fail('stability',e,dict(minutes=minutes));print(e);break
        time.sleep(min(20,max(0,end-time.monotonic())))
    record=dict(minutes=minutes,elapsed=time.monotonic()-start,completed=n,busy=lost,host=HOST,model='dense',mode='A',intervalSeconds=20)
    write(dest/('stability-'+tag+'.json'),record);print(record)
if __name__=='__main__':test(int(sys.argv[1]))
