import json,urllib.request as u,struct,math,re,platform
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
repo='unsloth/Qwen3-30B-A3B-GGUF'
rev='d5b1d57bd0b504ac62ae6c725904e96ef228dc74'
api=json.load(u.urlopen(f'https://huggingface.co/api/models/{repo}/revision/{rev}?blobs=true',timeout=25))
assert api['sha']==rev and api['cardData']['license']=='apache-2.0'
files=[x for x in api['siblings'] if x['rfilename'].startswith('BF16/')]
assert len(files)==2
tensors={}
def get(fmt):
 global pos
 v=struct.unpack_from('<'+fmt,buf,pos)[0];pos+=struct.calcsize('<'+fmt);return v
def value(k):
 global pos
 if k==8:
  n=get('Q');pos+=n;return buf[pos-n:pos].decode('utf8','replace')
 if k==9:
  typ,n=get('I'),get('Q')
  if n>1000000:raise ValueError('array')
  for _ in range(n):value(typ)
  return None
 return get('B b H h I i f ? x x Q q d'.split()[k])
for i,x in enumerate(files):
 url=f"https://huggingface.co/{repo}/resolve/{rev}/"+x['rfilename']
 with u.urlopen(u.Request(url,headers={'Range':'bytes=0-16777215'}),timeout=45) as r:
  assert r.status==206 and r.headers['Content-Range'].endswith('/'+str(x['size']))
  buf=r.read(16777216)
 assert buf[:8]==b'GGUF\x03\0\0\0'
 pos=8;nt,nk=get('Q'),get('Q')
 meta={value(8):value(get('I')) for _ in range(nk)}
 assert meta['split.count']==2 and meta['split.no']==i
 if not i:
  assert meta['general.architecture']=='qwen3moe' and [meta['qwen3moe.'+k] for k in ['block_count','expert_count','expert_used_count']]==[48,128,8]
  info={k:v for k,v in meta.items() if k.startswith('qwen3moe.')}
 end=0
 for _ in range(nt):
  name=value(8);shape=[get('Q') for j in range(get('I'))];typ=get('I');offset=get('Q')
  size=math.prod(shape)*{0:4,1:2,30:2}[typ]
  assert name not in tensors and offset%32==0 and offset>=end
  end=offset+size
  tensors[name]=dict(shard=i,shape=shape,typ=typ,offset=offset,size=size)
 assert (pos+31)//32*32+end<=x['size']
 print(i,nt,pos,flush=True)
experts={f'blk.{l}.ffn_{p}_exps.weight' for l in range(48) for p in ('gate','up','down')}
assert experts=={k for k in tensors if '_exps' in k} and all(tensors[k]['shape'][2]==128 for k in experts)
total=sum(t['size'] for t in tensors.values())
shared=total-sum(tensors[k]['size'] for k in experts)
print(total,shared,total/2**35)
Path('candidate.json').write_text(json.dumps(dict(repo=repo,revision=rev,license='apache-2.0',files=files,info=info,total=total,shared=shared,tensors=tensors)))
