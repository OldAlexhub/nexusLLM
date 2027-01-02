import json,platform,struct,glob
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
b=open(glob.glob('C:/models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf')[0],'rb').read(2000000)
def field(key):
 p=b.index(key.encode())+len(key)
 typ=struct.unpack_from('<I',b,p)[0];p+=4
 if typ==8:
  n=struct.unpack_from('<Q',b,p)[0]
  return b[p+8:p+8+n].decode()
 if typ==4:return struct.unpack_from('<I',b,p)[0]
 if typ==7:return bool(b[p])
meta={k:field(k) for k in ['general.name','general.architecture','general.file_type','tokenizer.ggml.bos_token_id','tokenizer.ggml.eos_token_id','tokenizer.chat_template','olmoe.expert_count','olmoe.expert_used_count']}
ref=json.loads(Path('tokenizer-reference.json').read_text('utf16'))
meta['matches']=ref['chat_template']==meta['tokenizer.chat_template']
meta['source']='https://huggingface.co/allenai/OLMoE-1B-7B-0924-Instruct/blob/7f1c97f440f06ce36705e4f2b843edb5925f4498/tokenizer_config.json'
Path('olmoe.json').write_text(json.dumps(meta,indent=2))
print({k:v for k,v in meta.items() if k!='tokenizer.chat_template'})
