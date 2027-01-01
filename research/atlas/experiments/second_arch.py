"""Budget a single repeat opportunity for the second architecture under fluctuating RAM."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from campaign_atlas import *
path,pin=files_for('qmoe')
print('checking pinned file',flush=True)
get_model('qmoe')
try:
    s.ready(need('qmoe','M',256,512),480)
    wait_for_lock(185)
    with exclusive():capacity((1024,512,256))
except Exception as e:
    fail('second-arch',e,dict(requested=256))
    raise
