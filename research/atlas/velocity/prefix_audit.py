import json,hashlib,platform
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
d=json.loads(Path('raw/prefix.json').read_bytes());fresh=json.loads(Path('raw/fresh.json').read_bytes())
a,b,c=d['events'];f=fresh['events'][0];x=a['result'];y=b['result'];z=f['result']
assert x['saved']>0 and y['reused']==32 and 'reused' not in c['result'] and 'reused' not in z
assert x['prompt_ids'][:32]==y['prompt_ids'][:32]==z['prompt_ids'][:32]
assert x['prompt_ids']!=y['prompt_ids'] and y['prompt_ids']==z['prompt_ids']
def expand(rows):
 out=[];offset=0
 for j in range(0,len(rows),48):
  group=rows[j:j+48]
  assert len(group)==48
  n=(len(group[0])-1)//8
  for layer,row in enumerate(group):
   assert len(row)==1+(1 if layer==47 else n)*8 and layer==row[0]
   for p in ([n-1] if layer==47 else range(n)):
    for k in range(8):out.append([offset+p,layer,k,row[1+(0 if layer==47 else p)*8+k]])
  offset+=n
 return out
prefix=expand(x['routes'][:48]);assert len(prefix)==(32*47+1)*8
full=expand(x['routes'][:48]+y['routes']);reference=expand(z['routes'])
assert len(full)==len(reference)==((len(z['prompt_ids'])+len(z['ids'])-1)*47+len(z['routes'])//48)*8
def digest(obj):return hashlib.sha256(json.dumps(obj,separators=(',',':')).encode()).hexdigest()
report=dict(groupsFresh=len(z['routes']),groupsRestore=len(y['routes']),rawEqual=y['routes']==z['routes'],skippedGroups=48,skippedSlots=len(prefix),prefixMismatch=sum(i!=j for i,j in zip(prefix,reference)),suffixMismatch=sum(i!=j for i,j in zip(full[len(prefix):],reference[len(prefix):])),totalOrderedSelections=len(full),reconstructed=digest(full),reference=digest(reference),probabilitiesAvailable=False,logitMatch=b['digest']==f['digest'],answerMatch=y['ids']==z['ids'],freshWall=fresh['duration'],reuseFrame=b['at']-a['at'],reuseGB=(b['device']['read_bytes']-a['device']['read_bytes'])/1e9,freshGB=fresh['device']['read_bytes']/1e9,firstBuildSeconds=x['prefix_ms']/1000,firstFullFrame=a['at'],freshModelInitMs=z['init_ms'],freshAttachMs=z['attach_ms'],restoreMs=y['prefix_ms'],savedBytes=x['saved'])
Path('prefix-audit.json').write_text(json.dumps(report,indent=1))
print(report)
assert full==reference and report['logitMatch'] and report['answerMatch']


