"""Build an isolated, single-file byte-check worker and a standard-library CPU plugin control."""
from pathlib import Path
import platform,os,shutil,hashlib,json
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
source=(base/'compile_bpm.py').read_text('utf-8-sig')
src=source.replace("base/'instrument'","base/'checker'").replace("out/'probe.cpp'","out/'checker.cpp'").replace("dest/'probe.exe'","dest/'checker.exe'").replace("base/'probe.json'","base/'checker.json'")
needle="assert t.count('resident_pages()')==1"
src=src.replace(needle,needle+'''
h=(out/'bindings.hpp').read_text()
h=h.replace('sources.open(path,mapped);','''+repr('''sources.open(path,mapped);
        check(sources.parts.size()==1 && mapped,"single GGUF check only");
        validator.open(path,std::ios::binary);check(validator.good(),"reference file");verify=true;''')+''')
(out/'checker.hpp').write_text(h)
t=t.replace('"bindings.hpp"','"checker.hpp"')
''')
(base/'compile_checker.py').write_text(src)
folder=base/'swapcpu'
folder.mkdir(exist_ok=True)
lab=Path(os.environ['BPM_RESOURCES'])/'lab'
pins=json.loads((base/'stock.json').read_bytes())
plug='ggml-cpu-alderlake.dll'
pins[plug]=json.loads((base/'build.json').read_bytes())['binaries'][plug]
for name,digest in pins.items():
 p=lab/('direct' if name==plug else 'standard')/name
 assert hashlib.sha256(p.read_bytes()).hexdigest()==digest
 shutil.copy2(p,folder)
(base/'swapcpu.json').write_text(json.dumps(pins))
