import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
import watch,monitor
from unittest.mock import patch
signal=dict(key='a',active=True,time=100)
assert watch.valid(signal,'a',101)
for s,k,t in [({},'a',100),(signal,'b',100),(signal,'a',103),(dict(signal,active=False),'a',101)]:
 assert not watch.valid(s,k,t)
for obj,name,v in [(monitor.s,'dev',{}),(monitor.platform,'node','wrong')]:
 with patch.object(obj,name,return_value=v):
  try:monitor.check('test',True)
  except RuntimeError:pass
  else:raise AssertionError(name)
print('PASS missing, stale, inactive, wrong nonce, missing disk, host mismatch')
