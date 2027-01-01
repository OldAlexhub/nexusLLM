"""Isolated information recovery experiment on actual Q4_K expert blocks.
Inputs to dot products are deterministic probes, not model hidden states.
"""
from pathlib import Path
import json,sys,os,time
import numpy as np
A=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(A))
from lab import dest,get_model,write,scratch,s,MB
sys.path.insert(0,str(A.parents[1]/'.nxllm-dev/src/llama.cpp/gguf-py'))
import gguf

def main():
    s.ready(96*MB,5)
    path,pin=get_model('sparse')
    model=json.loads((dest/'descriptor-sparse.json').read_bytes())
    assert model['pins']==[pin]
    rng=np.random.default_rng(411)
    rows=[];weights=[]
    with path.open('rb') as f:
        for layer in [0,4,8,12]:
            t=model['tensors'][f'blk.{layer}.ffn_gate_exps.weight']
            if t['type']!='Q4_K':continue
            for expert in range(8):
                f.seek(t['offset']+t['strides'][2]*expert)
                weights.append(np.frombuffer(f.read(144*64),np.uint8).reshape(64,144))
    w=np.concatenate(weights)
    d=lambda a:gguf.dequantize(a,gguf.GGMLQuantizationType.Q4_K).astype(np.float64)
    low=w.copy();low[:,16:] &= 0xee
    bits=np.packbits(np.stack([w[:,16:]&1,(w[:,16:]>>4)&1],-1).reshape(len(w),256),axis=1)
    with scratch() as tmp:
        start=time.perf_counter_ns();f=tmp/'residual';f.write_bytes(bits.tobytes())
        write_us=(time.perf_counter_ns()-start)/1000
        start=time.perf_counter_ns();stored=np.frombuffer(f.read_bytes(),np.uint8).reshape(len(w),32)
        restored=low.copy();lsb=np.unpackbits(stored,axis=1).reshape(len(w),128,2)
        restored[:,16:]|=lsb[:,:,0]|(lsb[:,:,1]<<4)
        elapsed=(time.perf_counter_ns()-start)/1000
    assert np.array_equal(restored,w)
    hi=d(w);lo=d(low);err=hi-lo
    # Fit block-level error from statistics of the truncated block on alternate layers.
    idx=np.arange(len(w));features=np.column_stack([np.ones(len(w)),lo.std(1),np.max(abs(lo),1),np.mean(abs(lo),1)])
    truth=np.linalg.norm(err,axis=1);train=idx<len(w)//2
    fit=np.linalg.lstsq(features[train],truth[train],rcond=None)[0]
    for j in range(3):
        subset=np.array_split(idx[~train],3)[j]
        x=rng.normal(size=(len(subset),256))
        target=(hi[subset]*x).sum(1);base=(lo[subset]*x).sum(1)
        for label,score in [('high',None),('low',None),('random',rng.random(len(subset))),('activationProxy',abs(base)),('sensitivityProxy',lo[subset].std(1)),('fittedProxy',features[subset]@fit)]:
            keep=np.ones(len(subset),bool) if label=='high' else np.zeros(len(subset),bool)
            if score is not None:keep[np.argsort(score)[-len(subset)//4:]]=True
            y=np.where(keep,target,base)
            rows.append(dict(fold=j,blocks=len(subset),method=label,addedPayload=int(keep.sum())*32,rmse=float(np.mean((target-y)**2)**.5),signChanges=int(np.count_nonzero(np.sign(y)!=np.sign(target)))))
    record=dict(pin=pin,blocks=len(w),exactBytes=True,fullBytes=w.nbytes,lowLogicalBytes=len(w)*112,lowAllocatedBytes=low.nbytes,residualBytes=bits.nbytes,writeUs=write_us,readAndRebuildUs=elapsed,seed=411,results=rows)
    write(dest/'precision.json',record)
    print(len(w),'blocks',record['residualBytes'],'residual bytes, exact reconstruction')
if __name__=='__main__':main()
