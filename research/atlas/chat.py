"""One shot local development bridge. No history, prompts or state in project receipts."""
import json,sys,ctypes,msvcrt,os
import lab
from lab import s,exclusive,scratch
if __name__=="__main__":
    if os.getenv('NXLLM_ATLAS_ENABLED')!='1' or os.getenv('NODE_ENV') not in ['test','development']:sys.exit(2)
    msg=json.loads(sys.stdin.buffer.readline(32770))
    n,cap,policy=msg['n'],msg['cap'],msg['policy']
    if not (1<=n<=1024 and cap in [256,512,1024] and policy in ['pipe','lru','decay']):sys.exit(2)
    roles={'system','user','assistant'}
    context='<|endoftext|>'
    for turn in msg['messages']:
        if turn['role'] not in roles:sys.exit(2)
        context+='<|'+turn['role']+'|>\n'+turn['content']+('<|endoftext|>' if turn['role']=='assistant' else '\n')
    context+='<|assistant|>\n'
    lab.prompt=lambda *args:context
    # Peek without a blocking reader holding the Windows stdin handle while
    # a child process starts. EOF or an explicit cancellation aborts the run.
    handle=ctypes.c_void_p(msvcrt.get_osfhandle(sys.stdin.fileno()))
    original=s.run
    def monitor(*args,**kwargs):
        def check(_):
            pending=ctypes.c_ulong()
            if not ctypes.windll.kernel32.PeekNamedPipe(handle,None,0,None,ctypes.byref(pending),None) or pending.value:
                raise InterruptedError()
        check(None)
        return original(*args,**kwargs,progress=check)
    s.run=monitor
    with exclusive(),scratch() as tmp:
        r=lab.run('sparse','L' if policy=='lru' else 'M',policy,cap,'',n,2048,tmp,chat=True,wait=1)['result']
    p=len(r['prompt_ids']);count=len(r['ids'])
    content=r['text'].split('<|endoftext|>')[0].strip()
    print(json.dumps(dict(content=content,finishReason='stop' if count<n else 'length',usage=dict(prompt_tokens=p,completion_tokens=count,total_tokens=p+count),timings=dict(prompt_ms=r['prefill_ms'],predicted_ms=r['decode_ms'],predicted_n=count))))
