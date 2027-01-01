"""Strict controlled assignment experiment. Never re-grade after seeing responses."""
from lab import *
def evaluate(sparse_model='sparse',batch=32):
    panel=json.loads((ROOT/'experiments/panel.json').read_text(encoding='utf-8-sig'))
    seed=4129;random.Random(seed).shuffle(panel)
    for i,(label,text,answer) in enumerate(panel):
        arms=[base(),sparse(model=sparse_model)]
        if i%2:arms.reverse()
        for model,mode,policy,cap,state in arms:
            if sparse_model=='qmoe' and model=='dense':continue
            ident=digest([panel,model,mode,policy,cap,binary(out/('standard' if mode=='A' else 'direct')),pins[model][1]])[:14]
            path=dest/f'quality-{label}-{ident}.json'
            if path.exists():
                prior=json.loads(path.read_bytes())[0]
                if (prior['batch'],prior['n'],prior['ctx'],prior['index'])!=(batch,12,512,i):
                    raise ValueError('different task configuration, use a separate results directory')
                continue
            guard()
            try:
                with scratch() as tmp:
                    row=run(model,mode,policy,cap,text,12,512,tmp,chat=True,wait=8,batch=batch)
                    words=row['result']['text']
                    for token in ['<|endoftext|>','<|im_end|>']:words=words.split(token)[0]
                    row.update(task=label,index=i,seed=seed,expected=answer,answer=words.strip(),correct=words.strip().casefold()==answer.casefold(),group='quality',rep=0)
                    write(path,[row]);print(label,model,row['correct'],flush=True)
            except Exception as e:
                fail(path.stem,e,arms)
                if s.reason(snap()):raise
if __name__=='__main__':
    from campaign_atlas import wait_for_lock
    wait_for_lock()
    with exclusive():evaluate()
