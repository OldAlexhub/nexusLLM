"""Guarded BF16 screen. Download into separate local storage only after sustained headroom."""
import urllib.request as u,hashlib,time,json,os
from pathlib import Path
import bench as b
from monitor import check,state,G
def status(msg):
 with Path('C:/ATLAS-Research/BPM-STATUS.md').open('a',encoding='utf8') as f:print(b.s.utc(),msg,file=f)
def stage():
 src=b.here/'candidate.json'
 if b.s.sha(src)!='a8d49cbb0db6ae0cce36ad95bc485af55b3c81784e454e1255dc324326a6e10f':raise RuntimeError('metadata')
 c=json.loads(src.read_bytes())
 dest=b.root.parent/'model-data'
 need=c['shared']+2*G # 512 MiB expert pool + 1536 MiB scratch, context and libraries
 total=sum(x['size'] for x in c['files'])
 def gate():
  check('bf16')
  snap=b.s.snap();why=b.s.reason(snap,need)
  d=b.s.dev(0);orig=json.loads(state.read_bytes())['origin']
  if why:
   b.log(refused='bf16',need=need,reason=why,snapshot=snap)
   raise RuntimeError(why)
  if snap['diskFree']<total*2+96*G or d['write_bytes']-orig['write_bytes']+total>156*G or d['read_bytes']-orig['read_bytes']+350*G>1020*G:raise RuntimeError('staging capacity')
 for i in range(30):gate();time.sleep(1)
 dest.mkdir(exist_ok=True)
 paths=[]
 for x in c['files']:
  path=dest/Path(x['rfilename']).name
  paths.append(path)
  url='https://huggingface.co/'+c['repo']+'/resolve/'+c['revision']+'/'+x['rfilename']
  tmp=path.with_suffix('.partial')
  if not path.exists():
   start=tmp.stat().st_size if tmp.exists() else 0
   if start<x['size']:
    status(f'Admission passed. Requesting {path.name} at byte {start}.')
    with u.urlopen(u.Request(url,headers={'Range':f'bytes={start}-'}),timeout=25) as r,tmp.open('ab') as f:
     if r.status!=206 or r.headers['Content-Range']!=f"bytes {start}-{x['size']-1}/{x['size']}":raise ValueError('range')
     while f.tell()<x['size']:
      gate()
      chunk=r.read(4*2**20)
      if not chunk:raise IOError('short response')
      gate();f.write(chunk)
      if f.tell()//(16*2**20)!=(f.tell()-len(chunk))//(16*2**20):
       f.flush();os.fsync(f.fileno())
       gate()
      if f.tell()//G!=(f.tell()-len(chunk))//G:
       b.log(shard=path.name,checkpointBytes=f.tell())
       status(f'{path.name} staged {f.tell()} / {x["size"]} bytes. Unverified. Budget and heartbeat in campaign folder.')
  p=path if path.exists() else tmp
  status(f'Checking SHA-256 of {path.name} locally.')
  h=hashlib.sha256()
  with p.open('rb') as f:
   while chunk:=f.read(8*2**20):
    gate();h.update(chunk)
    time.sleep(.026)
  if h.hexdigest()!=x['lfs']['sha256'] or p.stat().st_size!=x['size']:raise ValueError('checksum')
  if p!=path:p.rename(path)
  status(f'Verified {path.name} SHA-256 {h.hexdigest()}')
  b.log(verifiedShard=path.name,digest=h.hexdigest())
 b.model=paths[0];b.pin=hashlib.sha256(''.join(x['lfs']['sha256'] for x in c['files']).encode()).hexdigest()
 b.large_need=need
 b.expected=c['total']
 b.log(download='validated',pin=b.pin)



