"""One predeclared bounded follow-up after pressure interrupted the 2048-context cohort."""
from campaign import *

def followup():
    out=home/'phase1';out.mkdir(exist_ok=True)
    info=inventory()
    # Keep both runtimes in the signature. Do not combine contexts or alter
    # completed cells. The runner journals all interrupted attempts.
    opts=argparse.Namespace(action='retry',model='both',modes=None,tokens=8,cache=None,
        trials=5,duration=260,timeout=90,wait=65)
    todo=schedule(opts)
    pairs=[(0,job('sparse',x,32,ctx=512,task='extended',group='short-context')) for x in 'CE']
    desired=pairs+[t for t in todo if t[1]['group'] in ('primary','quality','control','sustained')]
    if '--idle' in sys.argv:
        # After observed interruptions prefer a stable start with more headroom.
        # Never lower the floor. Per-trial limits and the watchdog still apply.
        opts.wait=5
        desired.sort(key=lambda t:t[1]['group']!='quality')
        ready(1410*MB,160)
    execute(opts,info,out,desired)
if __name__=='__main__':
    with exclusive():followup()
