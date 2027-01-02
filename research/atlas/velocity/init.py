import sys,time,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
import bench as b
from monitor import state
from bootid import boot
from watch import valid
assert not valid({},'x',10) and not valid(dict(key='x',time=7,active=True),'x',10)
with b.exclusive():
 assert not state.exists()
 d=b.s.dev(0);assert d and b.ps.swap_memory().total
 a=dict(origin=d,boot=b.ps.boot_time())
 b.s.write(b.here/'continuity.json',dict(original=a,guid=boot(),counters=d))
 b.s.write(b.here/'epoch.json',dict(start=time.time()))
 b.s.write(state,a)
 print(b.s.snap(),d)
