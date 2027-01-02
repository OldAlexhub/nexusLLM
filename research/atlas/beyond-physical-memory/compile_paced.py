import platform,sys,os,subprocess as sp,shutil,json,hashlib
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
w=Path(os.environ['BPM_RESOURCES'])
old=w/'source'
src=old/'.nxllm-dev/src/llama.cpp'
out=base/'native'
dest=base/'paced'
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
needle='lane.request.issue(r.partFile->source'
assert h.count(needle)==1
h=h.replace(needle,'''// One producer. No saved credits after a stall. Limit payload issue to 235 MB/s.
                static thread_local auto eligible = Clock::now();
                std::this_thread::sleep_until(eligible);
                eligible = Clock::now() + std::chrono::nanoseconds((r.stride+1024)*1000000000ULL/235000000ULL);
                '''+needle)
(out/'paced.hpp').write_text(h)
t=t.replace('"bindings.hpp"','"paced.hpp"')
(out/'paced.cpp').write_text(t)
inc=['research/nvnm/phase15',out,src/'src',src/'include',src/'common',src/'vendor',src/'ggml/include','engine/tools']
libs=list((w/'lab/lazy').rglob('*.dll.a'))
sp.run([llvm/'clang++.exe','-std=c++17','-O2','-D_WIN32_WINNT=0x0A00','-DWINVER=0x0A00','-DNDEBUG','-DGGML_BACKEND_DL','-DGGML_SHARED','-DLLAMA_SHARED','-DLLAMA_SUBPROCESS',*['-I'+str(i) for i in inc],out/'paced.cpp','engine/tools/expert-stream.cpp',out/'reader.cpp',*libs,'-lpsapi','-o',dest/'paced.exe'],check=True)
(base/'paced.json').write_text(json.dumps({p.name:sha(p) for p in [*dest.iterdir(),*out.iterdir()]}))

