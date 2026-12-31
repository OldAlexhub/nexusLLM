"""Run pinned local models only. Each worker owns one model and exits after one request."""
from safety import *
import re,struct,random
from collections import defaultdict
models={
    'dense':('qwen2.5-0.5b-instruct-q4_k_m.gguf','74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'),
    'sparse':('olmoe-1b-7b-0924-instruct-q4_k_m.gguf','8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f')}
cases=json.loads((here/'cases.json').read_text('utf-8-sig'))['items']
def prompt(model,text):
    if model=='dense':return '<|im_start|>user\n'+text+'<|im_end|>\n<|im_start|>assistant\n'
    return '<|endoftext|><|user|>\n'+text+'\n<|assistant|>\n'
def setup(model):
    path=home/'models'/models[model][0]
    if sha(path)!=models[model][1]:raise ValueError("wrong model fingerprint")
    folder=home/('base' if model=='dense' else 'lazy/bin')
    if model=='dense':
        folder.mkdir(exist_ok=True)
        for p in Path('.nxllm-dev/build/engine-msvc/bin').glob('*.dll'):
            if p.name.startswith(('ggml','llama-common','llama.')):shutil.copyfile(p,folder/p.name)
    if not (folder/'llama.dll').exists():raise FileNotFoundError('build the isolated loader first')
    exe=folder/'nvnm-infer.exe'
    shutil.copyfile(home/'infer.exe',exe)
    return path,exe
def job(model,mode,n=8,cap=None,policy=None,depth=None,threads=4,ctx=512,batch=32,task='hello',group='primary',sample=True):
    if cap is None:cap=256 if model=='sparse' else 128
    if mode in 'AB':cap=0
    if policy is None:policy='adaptive' if mode=='F' else 'lru'
    if depth is None:depth=2 if mode in 'CEF' else 0
    if model not in models or len(mode)!=1 or mode not in 'ABCDEF' or (mode=='C' and model!='sparse'):raise ValueError('incompatible configuration')
    if not 1<=n<=1024 or not 0<=cap<=24576:raise ValueError('out of range')
    return dict(model=model,mode=mode,n=n,cap=cap,policy=policy,depth=depth,threads=threads,ctx=ctx,batch=batch,task=task,group=group,sample=sample)
def text_for(task):
    if task=='hello':return 'Say hello.'
    if task=='extended':return 'Write a JavaScript function to compute running averages. Explain your reasoning.'
    if task=='long':return 'Warehouse A is green. '+'Inventory was audited every Monday. '*200+'What color is warehouse A?'
    return next(x['prompt'] for x in cases if x['id']==task)
def need(j):
    full=j['mode'] in 'AB'
    amount=(4850 if full else (550 if j['ctx']<=512 else 950)) if j['model']=='sparse' else 720
    if j['policy']=='repack':amount+=550
    return (amount+j['cap']+max(0,j['ctx']-4096)//8)*MB
def worker(j,assets,disk,wait,timeout,logits,progress=None):
    path,exe=assets
    entry=home/'input.txt';entry.write_bytes(prompt(j['model'],text_for(j['task'])).encode())
    args=[exe,j['mode'],j['policy'],j['cap'],j['depth'],entry,logits,reserve//MB,
        '-m',path,'-n',j['n'],'-t',j['threads'],'-c',j['ctx'],'-b',j['batch'],'-ub',j['batch'],'-ngl',0]
    space((2+j['n'])*MB)
    data=run(args,disk,need(j),wait,timeout,.10 if j['sample'] else 0,.75 if j['group']=='cancel' else 0,progress)
    stdout=data.pop('stdout');stderr=data.pop('stderr')
    data['loader']=[x.strip().replace(str(home),'LAB') for x in stderr.splitlines() if 'buffer size' in x or 'CPU backend' in x]
    if data['exit'] or data['reason']:
        data['reason']=data['reason'] or ('worker exit '+str(data['exit']))
        (home/'last-error.log').write_text(stderr[-4000:],encoding='utf-8')
        print(data['reason'],stderr[-180:],flush=True)
    else:
        data['result']=json.loads(stdout.strip().splitlines()[-1])
        if len(data['result']['ids'])!=j['n']:raise ValueError('incomplete output')
        data['digest']=sha(logits)
    return data
def compare(a,b,n):
    import numpy as np
    with a.open('rb') as left,b.open('rb') as right:
        h=left.read(8)
        if h[:4]!=b'NXLG' or right.read(8)!=h:raise ValueError("verification header")
        width=struct.unpack('<I',h[4:])[0]
        if not 5<=width<=500000 or any(p.stat().st_size!=8+n*(4+width*4) for p in (a,b)):raise ValueError("verification size")
        absolute=relative=maximum=matches=0;first=None
        for i in range(n):
            if left.read(4)!=right.read(4) and first is None:first=i
            x,y=[np.frombuffer(f.read(width*4),dtype='<f4').astype(float) for f in (left,right)]
            if not np.isfinite(x).all() or not np.isfinite(y).all():raise ValueError('invalid logits')
            d=abs(x-y);maximum=max(maximum,float(d.max()));absolute+=float(d.sum())
            relative+=float((d/np.maximum(abs(x),1e-6)).sum())
            matches+=len(set(np.argpartition(x,-5)[-5:]) & set(np.argpartition(y,-5)[-5:]))
    return dict(exact=sha(a)==sha(b),firstDifferentToken=first,maxAbs=maximum,meanAbs=absolute/(width*n),
        meanRelative=relative/(width*n),top5Overlap=matches/(5*n),logits=width*n)
