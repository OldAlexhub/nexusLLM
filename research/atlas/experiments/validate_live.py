"""Run under runner's host lock. All fault injection is in a disposable scratch folder."""
import sys,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from lab import *
from models import describe,pieces
from unittest.mock import patch
def refuse(call,text):
    try:call()
    except (ValueError,RuntimeError) as e:
        if text not in str(e):raise
        return
    raise AssertionError(text)
def test():
    fake=dict(available=2*s.reserve,diskFree=s.freeFloor+1,commit=1,limit=100)
    assert not s.reason(fake)
    assert s.reason(dict(fake,available=0))=='physical reserve'
    assert s.reason(dict(fake,diskFree=0))=='disk floor'
    assert s.reason(dict(fake,commit=95))=='commit ceiling'
    refuse(lambda:s.space(s.budget+1),'storage limit')
    refuse(lambda:run('dense','M','pipe',256,'a',1,512,None),'mode')
    s.ready(950*MB,5);s.space(550*MB)
    with scratch() as tmp:
        src,pin=get_model('dense')
        tool=Path('.nxllm-dev/build/engine-msvc/bin/llama-gguf-split.exe').resolve()
        subprocess.run([tool,'--split-max-tensors','120',src,tmp/'split'],check=True,timeout=60)
        path=next(tmp.glob('split-00001*.gguf'));parts=pieces(path)
        meta=describe(path);d=describe(src,[pin])
        assert len(parts)>1 and (meta['parameters'],meta['payload'])==(d['parameters'],d['payload'])
        refuse(lambda:describe(parts[1]),'first shard')
        refuse(lambda:describe(path,['0'*64]*len(parts)),'pin mismatch')
        parts[-1].rename(tmp/'excluded')
        refuse(lambda:describe(path),'missing')
        text='red '*90
        a=run('dense','A','lru',0,text,2,512,tmp,state='save')
        refuse(lambda:run('dense','A','lru',0,text+'x',2,512,tmp,state='restore'),'state validation')
        with (tmp/'prefix.kv').open('ab') as f:f.write(b'!')
        refuse(lambda:run('dense','A','lru',0,text,2,512,tmp,state='restore'),'state validation')
        refuse(lambda:run('sparse','M','decay',256,'Say hello.',8,512,tmp,interrupt=.35),'test interruption')
        r=run('sparse','M','decay',256,'Say hello.',8,512,tmp)
        if HOST=='MOHAMEDGAD':assert r['digest']==json.loads(next(dest.glob('benchmark-hello-*.json')).read_bytes())[0]['digest']
    assert not tmp.exists()
    write(dest/'validation.json',dict(host=HOST,at=utc(),shards=len(parts),payload=meta['payload'],afterCancel=r['digest'],scratchRemoved=True,invalidStateRejected=True,guardTests=True))
if __name__=='__main__':test()

