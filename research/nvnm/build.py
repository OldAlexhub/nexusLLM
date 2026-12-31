from safety import *
def build(target):
    sp.run(['node','scripts/engine/fetch-llama-src.mjs','.nxllm-dev/src/llama.cpp'],check=True)
    p=Path('engine/tools/aligned-reader.cpp')
    src=p.read_text()
    if 'array<slot,4>' not in src or 'depth==4,' not in src:raise ValueError('review changed E4 reader')
    (home/'extended-reader.cpp').write_text(src.replace('array<slot,4>','array<slot,32>').replace('depth==4,','depth==4||depth==8||depth==16||depth==32,').replace('1, 2 or 4','1, 2, 4, 8, 16 or 32'))
    sp.run([str(here/'build.cmd'),str(home),target],check=True)
if __name__=='__main__':
    build(sys.argv[1])
