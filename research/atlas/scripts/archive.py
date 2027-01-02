"""Create the private review bundle using explicit project paths. No model weights or executables."""
from pathlib import Path
import zipfile,tempfile,hashlib,gzip,subprocess,sys,shutil,re
from verify_archive import verify
a=Path(__file__).resolve().parents[1];repo=a.parents[1]
if Path.cwd()!=repo:raise RuntimeError('run from repo root')
out=repo/'researchPaperwork';out.mkdir(exist_ok=True)
allowed={'.cff','.tex','.pdf','.docx','.md','.json','.csv','.jsonl','.gz','.bib','.txt','.py','.ps1','.mjs','.ts','.tsx','.r','.cpp','.hpp','.cmd','.png','.svg','.cmake'}
paths=[]
for root in [a,repo/'research/nvnm',repo/'benchmarks/results/nvnm-phase15/MOHAMEDGAD',repo/'benchmarks/results/nvnm']:
    paths.extend(p for p in root.rglob('*') if 'adaptive-residency' not in p.parts and p.is_file() and p.suffix.lower() in allowed and '__pycache__' not in p.parts)
paths.extend((repo/'docs').glob('NVNM*.md'))
paths.extend(repo/p for p in ['apps/server/src/http/routes/studio-nvnm.ts','apps/server/src/modules/chat/inference.ts','apps/server/src/modules/chat/atlas.ts','apps/server/src/modules/engine/workers.ts','apps/studio/src/nvnm.tsx','engine/lazy-experts.cmake','engine/tools/aligned-reader.cpp','engine/tools/expert-stream.cpp','scripts/engine/build-lazy-stream.cmd'])
for p in repo.glob('LICENSE*'):
    if p.is_file():paths.append(p)
for p in [a/'manuscript/ATLAS.pdf',a/'manuscript/ATLAS.docx',a/'supplementary/Briefing.pdf']:
    shutil.copyfile(p,out/('ATLAS_Briefing.pdf' if p.stem=='Briefing' else p.name))
name=out/'ATLAS_Research_Package.zip'
subprocess.run([sys.executable,'-B',a/'analysis/audit_release.py'],check=True)
with tempfile.TemporaryDirectory() as td:
    temp=Path(td);z=temp/'archive.zip';sums=[]
    with zipfile.ZipFile(z,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=7) as bundle:
        for p in sorted(set(paths)):
            rel=p.relative_to(repo).as_posix()
            if p.is_symlink() or not p.resolve().is_relative_to(repo) or p.stat().st_size>10*2**20:raise ValueError(rel)
            data=p.read_bytes()
            if p.suffix in ['.csv','.json','.gz','.jsonl']:
                blob=gzip.decompress(data) if p.suffix=='.gz' else data
                if re.search(rb'(?i)users[\\/]|(?:api[_-]?key|password|access_token)"\s*:\s*"[^"]+',blob):raise ValueError('review '+rel)
            sums.append(hashlib.sha256(data).hexdigest()+'  '+rel)
            bundle.writestr(rel,data)
        bundle.writestr('SHA256SUMS','\n'.join(sums)+'\n')
    extracted=temp/'verify'
    with zipfile.ZipFile(z) as bundle:
        if bundle.testzip():raise ValueError('CRC mismatch')
        bundle.extractall(extracted)
    verify(extracted)
    for script in ['checks.py','audit_release.py']:
        subprocess.run([sys.executable,'-B','research/atlas/analysis/'+script],cwd=extracted,check=True)
    shutil.copyfile(z,name)
print(name.name,name.stat().st_size,hashlib.sha256(name.read_bytes()).hexdigest())
