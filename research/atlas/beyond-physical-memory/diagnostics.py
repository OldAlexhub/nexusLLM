import sys,platform,re,json
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
sys.path.insert(0,str(Path(__file__).parent))
from analyze import base,write
rows=[]
for p in sorted((base/'raw').glob('diagnostic-*.json')):
 a=json.loads(p.read_bytes())
 if a['exit'] or a['reason']:continue
 e=a['events'][0];r=e['result'];text=r['text'].split('<|endoftext|>')[0].strip()
 lines=re.findall(r'(?im)^\s*FINAL:\s*([^\n]+)$',text)
 choice=lines[-1].strip() if lines else ''
 rows.append(dict(task=e['task'],expected=e['expected'],marked=choice,atCap=int(len(r['ids'])==160),EOS=int(r['ids'][-1]==50279),format=int(bool(choice) and text.endswith('FINAL: '+choice)),matched=int(choice.casefold()==e['expected'].casefold())))
 print(e['task'],e['expected'],repr(choice),len(r['ids']),text[-95:])
write('diagnostics.csv',rows)
