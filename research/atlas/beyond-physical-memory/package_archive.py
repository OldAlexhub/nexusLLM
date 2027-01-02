"""Create a research archive of the local review commit with portable measurement data."""
import json,csv,platform,os,re,hashlib,subprocess as sp,zipfile,shutil
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
out=base.parents[4]/'outputs'
out.mkdir(exist_ok=True)
work=base.parents[3]
repo=base.parents[2]
g=Path(os.environ['BPM_RESOURCES'])/'cmd/git.exe'
def git(*args):return sp.check_output([g,'-C',repo,*args]).decode().strip()
ref='b17a6d09792054f28402f66dd7b670a81491d9b1'
assert git('rev-parse','HEAD^')==ref and git('branch','--show-current')=='research/bpm-review'
files=git('ls-files','--','research/atlas/beyond-physical-memory').splitlines()
assert all(x.startswith('research/atlas/beyond-physical-memory/') for x in git('diff','--name-only',ref,'HEAD').splitlines())
git('diff','--binary','--output='+str(out/'ATLAS-local.patch'),ref,'HEAD')
clean=work/'review-check'
clean.mkdir(exist_ok=True)
sp.run([g,'-C',clean,'apply','--check',out/'ATLAS-local.patch'],check=True)
hashes={}
def add(name,data):
 assert not name.lower().endswith(('.dll','.gguf','.partial','.exe','.obj','.pem','.key'))
 assert not re.search(rb'(?i)[a-z]:[\\/]+users[\\/]',data),name
 assert (b'Bearer '+b'hf_') not in data and (b'github'+b'_pat_') not in data and (b'gh'+b'p_') not in data
 assert name not in hashes
 hashes[name]=hashlib.sha256(data).hexdigest()
 z.writestr(name,data)
def sanitize(data):
 return re.sub(rb'(?i)C:[\\]+Users[\\]+[^"\r\n]*?watch-([a-f0-9]+)\.json',rb'watch-\1.json',data)
with zipfile.ZipFile(out/'ATLAS-research.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
 prefix='research/atlas/beyond-physical-memory/'
 for name in files:add(name,(repo/name).read_bytes())
 for p in [*sorted((base/'raw').glob('*.json')),base/'io.jsonl',base/'heartbeat.jsonl',base/'windows.jsonl',base/'watch.log',base/'failures.csv',base/'budget.json']:
  add(prefix+p.relative_to(base).as_posix(),json.dumps({'origin':json.loads(p.read_bytes())['origin']}).encode() if p.name=='budget.json' else sanitize(p.read_bytes()))
 for name in ['experiments/panel.json','adaptive-residency/RESULTS.md','adaptive-residency/RESEARCH_REPORT.md','adaptive-residency/endurance.csv','adaptive-residency/publication.json','adaptive-residency/ATLAS.bib','adaptive-residency/CITATION.cff']:
  add('research/atlas/'+name,(base.parent/name).read_bytes())
 add('README.txt',('Open '+prefix+'RESEARCH_REPORT.md or Studio-Review.html. The raw archive redacts the local folder prefix of a failed watchdog read. No successful receipt is changed. Operating-system boot identity and build directories are excluded. Native numeric comparisons are summarized in CSV. The exact local evidence is preserved separately. Snapshot '+git('rev-parse','HEAD')+' based on '+ref+'.').encode())
 z.writestr('SHA256SUMS.txt',''.join(h+'  '+k+'\n' for k,h in sorted(hashes.items())))
with zipfile.ZipFile(out/'ATLAS-research.zip') as z:
 assert z.testzip() is None
 for k,h in hashes.items():assert hashlib.sha256(z.read(k)).hexdigest()==h
 for f,h in json.loads((base/'verified.json').read_bytes()).items():assert hashes[prefix+'raw/'+f]==h
for fn in ['ATLAS.pdf','ATLAS.docx','ATLAS.md','ATLAS.tex','ATLAS.bib','CITATION.cff','comparison.png','hierarchy.png','Studio-Review.html','metrics.csv','RESEARCH_REPORT.md']:
 shutil.copy2(base/fn,out/fn)
report=(base/'RESEARCH_REPORT.md').read_text('utf8')
report=re.sub(r'\[([^\]]+)\]\(([^)]+)\)',lambda m:m.group(0) if m[2] in ('ATLAS.md','Studio-Review.html','metrics.csv') else m[1]+' (`'+m[2]+'`)',report)
report=report.replace('## Capacity demonstrated','[Download the complete evidence archive](ATLAS-research.zip). Relative evidence paths below refer to research/atlas/beyond-physical-memory/ in the archive.\n\n## Capacity demonstrated')
(out/'RESEARCH_REPORT.md').write_text(report,'utf8')
with zipfile.ZipFile(out/'ATLAS-manuscript.zip','w',zipfile.ZIP_DEFLATED) as f:
 for fn in ['ATLAS.pdf','ATLAS.docx','ATLAS.md','ATLAS.tex','ATLAS.bib','CITATION.cff','comparison.png','hierarchy.png','publication.json']:
  f.write(base/fn,fn)
print('Verified archive entries',len(hashes),'commit',git('rev-parse','HEAD'))



