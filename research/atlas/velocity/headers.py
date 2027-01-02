from pathlib import Path
import json,struct,math,platform
assert platform.node().upper()=='SERVER-OAH'
src=Path('../beyond-physical-memory/candidate.py').read_text('utf-8-sig')
exec(src[src.index('def get(fmt)'):src.index('for i,x in enumerate(files):')])
reports=[]
for p in Path('.').glob('*-GGUF.json'):
 c=json.loads(p.read_text('utf-8-sig'))
 for i,f in enumerate(c['files']):
  local=Path(f'{p.stem}-{i}.local')
  if not local.exists():continue
  buf=local.read_bytes()
  assert buf[:8]==b'GGUF\x03\0\0\0'
  pos=8;nt,nk=get('Q'),get('Q')
  meta={value(8):value(get('I')) for _ in range(nk)}
  arch=meta.get('general.architecture',c['architecture']); assert arch==c['architecture']
  rows=[]
  for _ in range(nt):
   name=value(8);shape=[get('Q') for j in range(get('I'))];typ=get('I');offset=get('Q')
   rows.append((offset,name,shape,typ))
  rows.sort()
  start=math.ceil(pos/32)*32
  sizes=[b[0]-a[0] for a,b in zip(rows,rows[1:])]+[f['size']-start-rows[-1][0]]
  assert all(x>0 for x in sizes)
  shared=sum(n for n,r in zip(sizes,rows) if '_exps.weight' not in r[1])
  reports.append(dict(file=f['rfilename'],arch=arch,shared=shared,total=sum(sizes),experts=meta.get(arch+'.expert_count'),active=meta.get(arch+'.expert_used_count'),layers=meta.get(arch+'.block_count'),n=nt,projections=sorted(set(x[1].split('.')[-2] for x in rows if '_exps' in x[1]))))
Path('headers.json').write_text(json.dumps(reports,indent=1))
for x in reports:print(x['file'],x['total'],x['shared'],x['projections'])

