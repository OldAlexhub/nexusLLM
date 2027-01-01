"""Generate a private ABI from the pinned, audited Phase 1.5 sources."""
from pathlib import Path
import sys, subprocess, shutil
ROOT=Path(__file__).resolve().parent
P=ROOT.parent/'nvnm'/'phase15'
sys.path.insert(0,str(P))
import build15 as old
from build15 import sub
from safety import home, space, MB, ready, sha
from campaign import exclusive
out=home/'atlas-tools'
def cmd(target):
    ready(720*MB,8)
    subprocess.run([str(P/'build.cmd'),str(out),target],check=True)
def plugin():
    old.buildroot=out
    old.cpu()
    for f in ('ggml-cpu.c','tiled/tiled.cpp'):
        path=out/'ggml/src/ggml-cpu'/f
        t=path.read_text(encoding='utf8')
        t=sub(t,'(t)->ne[2]==64','(t)->ne[2]>0')
        t=sub(t,'const char* row[64];volatile long visits[64];','const char** row;volatile long* visits;long long count;')
        t=sub(t,'id>=64','id>=t->count')
        path.write_text(t.replace('NX15BIND','ATLSBIND').replace('nx15_abi','atlas_abi').replace('return 16;}','return 41;}'),encoding='utf8')
    cmd('cpu')
def build(target):
    space(400*MB)
    out.mkdir(exist_ok=True)
    if target in ('plugin','all'):plugin()
    if target in ('worker','all'):
        from native import generate
        generate(out,P)
        cmd('worker')
        for variant in ['standard','direct']:
            folder=out/variant
            folder.mkdir(exist_ok=True)
            source=home/'lazy/bin' if variant=='direct' else Path('.nxllm-dev/build/engine-msvc/bin')
            for dll in source.glob('*.dll'):
                if dll.name.startswith(('llama.','llama-common','ggml')) and not (variant=='direct' and dll.name.startswith('ggml-cpu-')):
                    shutil.copyfile(dll,folder/dll.name)
            if variant=='direct':
                plugin_path=next((out/'cpu15').rglob('ggml-cpu-alderlake.dll'))
                shutil.copyfile(plugin_path,folder/plugin_path.name)
            shutil.copyfile(out/'worker.exe',folder/'atlas.exe')
            if not (folder/'llama.dll').exists():raise ValueError('Missing runtime '+str(source))
if __name__=='__main__':
    with exclusive():build(sys.argv[1] if len(sys.argv)>1 else 'all')
