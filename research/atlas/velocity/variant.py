from pathlib import Path
import platform
assert platform.node().upper()=='SERVER-OAH'
t=Path('build.py').read_text(encoding='utf-8-sig')
t=t[:t.index("Path('native/velocity.cpp')")]+'''
edit('for(int i=0;i<p.n_predict;i++){','int nextIndex=-1;for(int i=0;i<p.n_predict;i++){')
edit('llama_sampler_sample(greedy.get(),ctx.get(),-1)','llama_sampler_sample(greedy.get(),ctx.get(),nextIndex)')
edit('llama_get_logits_ith(ctx.get(),-1);','llama_get_logits_ith(ctx.get(),nextIndex);nextIndex=-1;')
edit('        process(&token,1);','        if(getenv("VEL_LOOKUP")){\\n'+Path('lookup.inc').read_text('utf-8-sig')+'\\n        }\\n        process(&token,1);')
edit('if(i+1==p.n_predict)break;', 'if(i+1==p.n_predict)break;')
hdr=Path("native/bindings.hpp").read_text()
needle="            for(auto s:misses)for(auto& r:trio){"
assert hdr.count(needle)==1
Path("native/ordered.hpp").write_text(hdr.replace(needle,Path("order.inc").read_text("utf-8-sig")+chr(10)+needle))
edit('#include "bindings.hpp"','#include "ordered.hpp"')
Path('native/advanced.cpp').write_text(t)
c=Path('compile_bpm.py').read_text('utf-8-sig')
c=c.replace("'instrument'","'advanced'").replace("'probe.exe'","'advanced.exe'").replace("'probe.json'","'advanced.json'")
exec(c[:c.index('t=(out/')]+c[c.index('inc=['):].replace('probe.cpp','advanced.cpp'))
'''
exec(t)


