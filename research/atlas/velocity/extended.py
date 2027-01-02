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
edit('w.routes.clear();',Path("extended.inc").read_text("utf-8-sig")+chr(10)+'    w.routes.clear();')
t=t.replace('out["content_ms"].push_back(ms(start));','out["content_ms"].push_back(ms(start));std::cerr<<"VEL_CONTENT "<<request<<" "<<i<<std::endl;')
edit('out["request"]=request;', 'out["request"]=request;out["limit"]=p.n_predict;')
hdr=Path("native/bindings.hpp").read_text()
needle="            for(auto s:misses)for(auto& r:trio){"
assert hdr.count(needle)==1
Path("native/waves.hpp").write_text(hdr.replace(needle,Path("wave.inc").read_text("utf-8-sig")+chr(10)+needle))
edit('#include "bindings.hpp"','#include "waves.hpp"')
Path('native/extended.cpp').write_text(t)
c=Path('compile_bpm.py').read_text('utf-8-sig')
c=c.replace("'instrument'","'extended'").replace("'probe.exe'","'extended.exe'").replace("'probe.json'","'extended.json'")
exec(c[:c.index('t=(out/')]+c[c.index('inc=['):].replace('probe.cpp','extended.cpp'))
'''
exec(t)






