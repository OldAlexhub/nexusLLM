"""Build controlled CPU plugins from a private copy without modifying the supplied lab."""
import hashlib,os,json,platform,shutil,subprocess as sp,sys
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
here=Path(__file__).resolve().parent
base=here.parents[3]/'kernels'
w=Path(os.environ['BPM_RESOURCES'])
src=w/'source/.nxllm-dev/src/llama.cpp/ggml'
patched=w/'lab/atlas-tools/ggml'
llvm=w/'llvm-mingw-20261215-ucrt-x86_64/bin'
os.environ.update(CC='clang',CXX='clang++',PATH=os.pathsep.join(map(str,[llvm,w/'cmd',w/'py/cmake/data/bin',w/'py/ninja-1.13.2.data/scripts',os.environ['PATH']])))
build=json.loads((here/'build.json').read_bytes())
def sha(x):return hashlib.sha256(x.read_bytes()).hexdigest()
def command(*args):
 sp.run(args,check=True,creationflags=sp.CREATE_NO_WINDOW|sp.BELOW_NORMAL_PRIORITY_CLASS)
if sp.check_output(['git','-C',src,'rev-parse','HEAD']).strip()!=b'171527522610996f5f0acf12334e185156ca8f44':raise RuntimeError('upstream')
assert not sp.check_output(['git','-C',src,'status','--short','--','.'])
base.mkdir(exist_ok=True)
manifest={}
for patch in [False,True]:
 root=base/('hook' if patch else 'plain')
 (root/'ggml').mkdir(parents=True,exist_ok=True)
 shutil.copy2(w/'lab/atlas-tools/CMakeLists.txt',root)
 for name in ['cmake','include','src']:
  shutil.copytree(src/name,root/'ggml'/name,dirs_exist_ok=True)
 for f in src.glob('*'):
  if f.is_file():shutil.copy2(f,root/'ggml')
 changes={}
 for name in ['src/ggml-cpu/ggml-cpu.c','src/ggml-cpu/tiled/tiled.cpp']:
  if patch:
   assert b'ATLSBIND' in (patched/name).read_bytes()
   shutil.copy2(patched/name,root/'ggml'/name)
  changes[name]=sha(root/'ggml'/name)
 for llamafile in ['ON','OFF']:
  label=root.name+llamafile
  folder=base/label
  command('cmake','-S',root,'-B',folder,*build['flags'],'-DCMAKE_MODULE_LINKER_FLAGS=-Wl,--export-all-symbols','-DGGML_LLAMAFILE='+llamafile)
  command('cmake','--build',folder,'--target','ggml-cpu-alderlake','-j','1')
  dll=folder/'bin/ggml-cpu-alderlake.dll'
  lines=(folder/'build.ninja').read_text().splitlines()
  idx=next(i for i,line in enumerate(lines) if 'alderlake.dir' in line and 'ggml-cpu.c.obj:' in line)
  defs=next(x.strip() for x in lines[idx:idx+10] if 'DEFINES =' in x)
  assert ('GGML_USE_LLAMAFILE' in defs)==(llamafile=='ON')
  flags=next(x.strip() for x in lines[idx:idx+10] if 'FLAGS =' in x)
  manifest[label]=dict(sources=changes,dll=sha(dll),flags=flags,definitions=defs)
  print(label,sha(dll),flush=True)
  for runtime in (['stock','bound'] if patch else ['stock']):
   folder=here/(runtime+label)
   folder.mkdir(exist_ok=True)
   pins=json.loads((here/'stock.json').read_bytes()) if runtime=='stock' else build['binaries'].copy()
   for fn,d in pins.items():
    p=w/'lab'/('standard' if runtime=='stock' else 'direct')/fn
    if fn==dll.name:p=dll
    else:assert sha(p)==d
    shutil.copy2(p,folder);pins[fn]=sha(folder/fn)
   (here/(folder.name+'.json')).write_text(json.dumps(pins))
(here/'kernels.json').write_text(json.dumps(manifest,indent=1))
