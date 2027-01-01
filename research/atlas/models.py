"""Physical GGUF descriptor. No virtual capacity credit and no mutation of source files."""
from pathlib import Path
import re,sys,math,hashlib,json,os
from lab import dest,pins,files_for,s,ROOT,write,home,device,need,sha,verified
sys.path.insert(0,str(ROOT.parents[1]/'.nxllm-dev/src/llama.cpp/gguf-py'))
import gguf
pins['qmoe']=('Qwen3-30B-A3B-Q4_K_M.gguf','0d003f6662faee786ed5da3e31b29c978de5ae5d275c8794c606a7f3c01aa8f5')
def require(value,label):
    if not value:raise ValueError(label)
def pieces(path):
    m=re.fullmatch(r'(.+)-(\d{5})-of-(\d{5})\.gguf',path.name,re.I)
    if not m:return [path]
    n=int(m[3]);require(0<n<=256 and int(m[2])==1,'first shard expected')
    return [path.with_name(f'{m[1]}-{i+1:05}-of-{n:05}.gguf') for i in range(n)]
def describe(path,expected=None):
    shards=pieces(path)
    require(all(f.is_file() and not f.is_symlink() for f in shards),'missing file')
    entries={};digests=[];top={};counts={};total=0
    for number,file in enumerate(shards):
        st=file.stat()
        if expected:
            require(len(expected)==len(shards),'incorrect digest count')
            key=verified(file,expected[number],st.st_size,st.st_mtime_ns)
        else:key=sha(file)
        digests.append(key)
        with file.open('rb') as stream:require(stream.read(8)==b'GGUF\x03\0\0\0','GGUF v3 only')
        r=gguf.GGUFReader(str(file),'r')
        def field(k,default=None):
            x=r.get_field(k)
            return default if x is None else x.contents()
        require(field('split.count',1)==len(shards) and field('split.no',0)==number,'invalid split sequence')
        if number==0:
            arch=field('general.architecture')
            require(isinstance(arch,str),'missing architecture')
            keys=['block_count','embedding_length','context_length','expert_count','expert_used_count','expert_shared_count','attention.head_count','attention.head_count_kv','attention.key_length','attention.value_length','expert_feed_forward_length']
            top={k:field(arch+'.'+k) for k in keys}
            declared=field('split.tensors.count')
        else:require(field('general.architecture',arch)==arch and field('split.tensors.count',declared)==declared,'inconsistent shards')
        align=int(r.alignment);end=int(r.data_offset)
        require(align>=1 and align&(align-1)==0,'bad alignment')
        for t in sorted(r.tensors,key=lambda z:z.data_offset):
            shape=list(map(int,t.shape));off=int(t.data_offset);n=int(t.n_bytes)
            block,width=gguf.GGML_QUANT_SIZES[t.tensor_type]
            require(t.name not in entries and 1<=len(shape)<=4 and min(shape)>0 and shape[0]%block==0,'shape or duplicate')
            require(n*block==math.prod(shape)*width and off%align==0 and end<=off<=st.st_size-n,'bad tensor range')
            end=off+n
            strides=[width]+[math.prod(shape[:j])*width//block for j in range(1,len(shape))]
            typ=t.tensor_type.name
            counts[typ]=counts.get(typ,0)+n
            entries[t.name]=dict(shard=number,shape=shape,alignment=align,offset=off,bytes=n,type=typ,block=block,strides=strides)
            total+=n
        del r
        require(file.stat().st_mtime_ns==st.st_mtime_ns,'file changed')
    require(declared in (None,len(entries)) and (len(shards)==1 or declared is not None),'aggregate tensor count')
    routed={k:v for k,v in entries.items() if '_exps' in k}
    stream=arch in ('qwen3moe','olmoe')
    widthMax=[0,0,0];slot=0
    if stream:
        count,used,layers=map(int,(top['expert_count'],top['expert_used_count'],top['block_count']))
        require(0<used<=count<=4096 and 0<layers<=1024 and len(routed)==3*layers,'router dimensions')
        for l in range(layers):
            for i,proj in enumerate(['gate','up','down']):
                t=routed[f'blk.{l}.ffn_{proj}_exps.weight']
                require(len(t['shape'])==3 and t['shape'][2]==count and t['strides'][2]*count==t['bytes'] and t['strides'][2]%32==0 and t['offset']%32==0,'incompatible projections')
                widthMax[i]=max(widthMax[i],t['strides'][2])
        slot=sum((x+4095+4095)//4096*4096 for x in widthMax)
    weights=sum(t['bytes'] for t in routed.values())
    return dict(name=path.name,architecture=arch,metadata=top,pins=digests,shards=len(shards),tensorCount=len(entries),parameters=sum(math.prod(t['shape']) for t in entries.values()),payload=total,routed=weights,otherWeights=total-weights,quantBytes=counts,adapter='three-projection' if stream else 'dense control' if arch in ('qwen2','qwen3') else 'inventory only',maxSlotBytes=slot,tensors=entries)
def discover():
    rows=[]
    for name in pins:
        path,pin=files_for(name)
        if not path.is_file():
            rows.append(dict(model=name,missing=True));continue
        d=describe(path,[pin])
        d['model']=name;d['device']=device(path.drive)
        write(dest/('descriptor-'+name+'.json'),d)
        d.pop('tensors');rows.append(d)
        print(name,d['payload'],d['device'],flush=True)
    write(dest/'models.json',rows)
    return rows
if __name__=='__main__':discover()
