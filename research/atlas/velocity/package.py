import os,json,hashlib,platform,zipfile,subprocess as sp,shutil,re
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent;repo=base.parents[2];work=repo.parent;out=work.parent/'outputs/Velocity'
out.mkdir(exist_ok=True,parents=True)
os.chdir(base)
manifest={}
def sha(data):return hashlib.sha256(data).hexdigest()
def safe(data,name):
 assert not re.search(rb'(?i)[a-z]:[\\/]+users[\\/]',data),name
 for key in [b'github'+b'_pat_',b'gh'+b'p_',b'Bearer '+b'hf_',b'PRIVATE '+b'KEY-----']:
  assert key not in data,name
def git(*args):
 return sp.check_output([Path(os.environ['BPM_RESOURCES'])/'cmd/git.exe','-C',repo,*args]).decode().strip()
start='ff6d4722a2ada301ff7b745b093bcd7df621a897'
prefix='research/atlas/velocity/'
assert git('branch','--show-current')=='research/atlas-velocity' and git('rev-parse','HEAD^')==start
assert not git('status','--porcelain','--',prefix)
changes=git('diff','--name-only',start,'HEAD').splitlines()
assert changes and all(x.startswith(prefix) for x in changes)
patch=out/'Velocity-review.patch'
git('diff','--binary','--output='+str(patch),start,'HEAD')
safe(patch.read_bytes(),patch.name)
check=work/'velocity-check';check.mkdir(exist_ok=True)
sp.run([Path(os.environ['BPM_RESOURCES'])/'cmd/git.exe','-C',check,'apply','--check',patch],check=True)
paper=['VELOCITY.'+x for x in ['md','docx','pdf','tex','bib']]+['publication.json','CITATION.cff']+[f'figure{i:02}.png' for i in range(1,11)]
def add(name,raw):
 assert not name.lower().endswith(('.local','.dll','.exe','.key','.pem','.gguf','.obj','.nxlg','.bin','.tmp','.partial'))
 safe(raw,name);assert name not in manifest,name
 manifest[name]=sha(raw);archive.writestr(name,raw)
with zipfile.ZipFile(out/'Velocity-evidence.zip','w',zipfile.ZIP_DEFLATED,compresslevel=5) as archive:
 for path in changes:add(path,(repo/path).read_bytes())
 for path in [*sorted(Path('raw').glob('*.json')),*sorted(Path('raw').glob('*.frame')),*Path('.').glob('*.jsonl'),Path('watch.log'),*Path('.').glob('*.csv'),*map(Path,paper)]:
  name=prefix+path.as_posix()
  if name not in manifest:add(name,path.read_bytes())
 add(prefix+'budget-origin.json',json.dumps(json.loads(Path('budget.json').read_bytes())['origin']).encode())
 for name in ['experiments/panel.json','beyond-physical-memory/verified.json','beyond-physical-memory/metrics.csv','beyond-physical-memory/INTELLIGENCE_EVALUATION.md','beyond-physical-memory/kernel-comparison.csv','beyond-physical-memory/RESEARCH_REPORT.md','beyond-physical-memory/candidate.py']:
  add('research/atlas/'+name,(base.parent/name).read_bytes())
 for tag in ['BF16-0L','BF16-0M-retry','BF16-1L','BF16-1M','wide-0','wide-1']:
  path=work/'bpm/research/atlas/beyond-physical-memory/raw'/(tag+'.json')
  assert sha(path.read_bytes())==json.loads(Path('../beyond-physical-memory/verified.json').read_bytes())[path.name]
  add('research/atlas/beyond-physical-memory/raw/'+path.name,path.read_bytes())
 add('README.txt',('Open '+prefix+'VELOCITY_RESEARCH_REPORT.md. Extract at the project root for offline analysis. Measurements include only experiment fixtures. The local research commit is '+git('rev-parse','HEAD')+' on '+start+'. No model, binaries, server credentials or persistent state are distributed. A full historical lab and admission are required to execute trials. See REPRODUCIBILITY.md.').encode())
 archive.writestr('SHA256SUMS.txt',''.join(f'{digest}  {name}\n' for name,digest in sorted(manifest.items())))
with zipfile.ZipFile(out/'Velocity-evidence.zip') as z:
 assert z.testzip() is None
 for name,digest in manifest.items():assert sha(z.read(name))==digest
 for name,digest in json.loads(Path('receipts.json').read_bytes()).items():assert manifest[prefix+'raw/'+name]==digest
with zipfile.ZipFile(out/'Velocity-manuscript.zip','w',zipfile.ZIP_DEFLATED) as z:
 for name in paper:z.write(name,name)
for name in paper+['VELOCITY_RESEARCH_REPORT.md','STUDIO_HANDOFF.md','runs.csv','requests.csv','generation.csv','long-generation.csv','long-checkpoints.csv','quality-review.csv','prefix-audit.json','LATENCY_WATERFALL.svg','Studio-Review.html','all-frames.csv','grades.csv']:
 shutil.copy2(name,out/name)
(out/'SHA256SUMS.txt').write_text(''.join(sha(x.read_bytes())+'  '+x.name+'\n' for x in sorted(out.iterdir()) if x.name!='SHA256SUMS.txt' and x.is_file()))
print('Checksummed',len(manifest),'entries',git('rev-parse','HEAD'),sha((out/'Velocity-evidence.zip').read_bytes()))

