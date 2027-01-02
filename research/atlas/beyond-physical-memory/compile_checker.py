import platform,sys,os,subprocess as sp,shutil,json,hashlib
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
w=Path(os.environ['BPM_RESOURCES'])
old=w/'source'
src=old/'.nxllm-dev/src/llama.cpp'
out=base/'native'
dest=base/'checker'
dest.mkdir(exist_ok=True)
os.chdir(old)
llvm=w/'llvm-mingw-20261215-ucrt-x86_64/bin'
os.environ['PATH']=str(llvm)+';'+os.environ['PATH']
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
assert sp.check_output([w/'cmd/git.exe','-C',src,'rev-parse','HEAD']).strip()==b'171527522610996f5f0acf12334e185156ca8f44'
assert not sp.check_output([w/'cmd/git.exe','-C',src,'status','--short','--','src','common','ggml','include'])
for name,d in json.loads((base/'build.json').read_bytes())['binaries'].items():
 p=w/'lab/direct'/name
 assert sha(p)==d
 if p.suffix=='.dll':shutil.copy2(p,dest)
t=(out/'driver.cpp').read_text().replace('json memory(){','#include "residency.hpp"\njson memory(){').replace('return {{"peakWS"','return {{"residency",resident_pages()},{"peakWS"')
assert t.count('resident_pages()')==1
h=(out/'bindings.hpp').read_text()
h=h.replace('sources.open(path,mapped);','sources.open(path,mapped);\n        check(sources.parts.size()==1 && mapped,"single GGUF check only");\n        validator.open(path,std::ios::binary);check(validator.good(),"reference file");verify=true;')
(out/'checker.hpp').write_text(h)
t=t.replace('"bindings.hpp"','"checker.hpp"')

(out/'checker.cpp').write_text(t)
inc=['research/nvnm/phase15',out,src/'src',src/'include',src/'common',src/'vendor',src/'ggml/include','engine/tools']
libs=list((w/'lab/lazy').rglob('*.dll.a'))
sp.run([llvm/'clang++.exe','-std=c++17','-O2','-D_WIN32_WINNT=0x0A00','-DWINVER=0x0A00','-DNDEBUG','-DGGML_BACKEND_DL','-DGGML_SHARED','-DLLAMA_SHARED','-DLLAMA_SUBPROCESS',*['-I'+str(i) for i in inc],out/'checker.cpp','engine/tools/expert-stream.cpp',out/'reader.cpp',*libs,'-lpsapi','-o',dest/'checker.exe'],check=True)
(base/'checker.json').write_text(json.dumps({p.name:sha(p) for p in [*dest.iterdir(),*out.iterdir()]}))
