import json,hashlib,os,platform
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
here=Path(__file__).resolve().parent
source=(here/'compile_bpm.py').read_text('utf-8-sig')
src=source.replace("base/'instrument'","base/'live'").replace("out/'probe.cpp'","out/'live.cpp'").replace("dest/'probe.exe'","dest/'live.exe'").replace("base/'probe.json'","base/'live.json'")
needle="assert t.count('resident_pages()')==1"
src=src.replace(needle,needle+"""
h=(out/'bindings.hpp').read_text()
def edit(x,y):
 global h
 assert h.count(x)==1
 h=h.replace(x,y)
edit('    size_t attach(', (out/'lookahead.inc').read_text('utf-8-sig')+'\\n    size_t attach(')
edit('        pool.resize(count);','''        configurePredictor();
        check(count>64,"reserve one slot");
        nextPage.alloc(quantum);persistentBytes+=quantum;
        pool.resize(count-1);''')
edit('        if(packed.count(layer*experts)){','        consumePrediction(misses);\\n        if(packed.count(layer*experts)){')
edit('        if(!pipeline)while(active)retire();','        anticipate(unique);\\n        if(!pipeline)while(active)retire();')
edit('return {{"requests",requests}', '''return {{"forecastMode",intervention},{"usefulForecasts",useful},{"wastedForecasts",wasted},
          {"forecastBytes",traffic},{"forecastUsefulBytes",usefulAligned},{"forecastPayload",predictedPayload},
          {"forecastMs",forecastMs},{"forecastWaitMs",awaitMs},{"requests",requests}''')
edit('check(!active&&todo.empty()&&attached,"undrained backend");','check(!active&&todo.empty()&&attached&&predicted<0&&epoch==useful+wasted,"undrained backend");')
(out/'live.hpp').write_text(h)
t=t.replace('"bindings.hpp"','"live.hpp"')
dll='ggml-cpu-alderlake.dll'
assert sha(base/'boundhookON'/dll)==json.loads((base/'boundhookON.json').read_bytes())[dll]
shutil.copy2(base/'boundhookON'/dll,dest)
""")
(here/'compile_live.py').write_text(src)
f=next(here.glob('*.state.json'))
assert f.name.startswith('a50991df')
m=json.loads(f.read_bytes())
m['tr']=[[l,x,[(int(k),v) for k,v in counts.items()]] for l,x,counts in m['tr']]
(here/'live-training.json').write_text(json.dumps(dict(pin=m['pin'],tr=m['tr']),separators=(',',':')))
print(hashlib.sha256((here/'live-training.json').read_bytes()).hexdigest())
