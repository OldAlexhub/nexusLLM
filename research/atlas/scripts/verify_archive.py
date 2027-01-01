"""Run from the extracted root before regeneration."""
from pathlib import Path
import hashlib
def verify(root):
    count=0
    for line in (root/'SHA256SUMS').read_text(encoding='utf-8').splitlines():
        expected,rel=line.split('  ',1)
        target=(root/rel).resolve()
        if not target.is_relative_to(root.resolve()) or hashlib.sha256(target.read_bytes()).hexdigest()!=expected:
            raise ValueError('Invalid archive member '+rel)
        count+=1
    if not count:raise ValueError('Empty index')
    print(count,'verified members')
if __name__=='__main__':verify(Path.cwd())
