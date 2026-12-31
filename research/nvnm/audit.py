"""Recompute prior E4 rows from the checked-in trials, without importing paths or prompts."""
import hashlib,json,statistics as st
from pathlib import Path
root=Path('benchmarks/results')
agg=json.loads((root/'2026-11-29-nvme-inference-summary.json').read_bytes())
out=[]
for path in sorted(root.glob('*e4-stream-smoke.json')):
    j=json.loads(path.read_bytes()); env=j['environment']
    expected=agg['inputs'].get(path.name)
    if expected: assert expected['sha256'] in [hashlib.sha256(b).hexdigest() for b in (path.read_bytes(),path.read_bytes().replace(b'\r\n',b'\n'))]
    pairs={t['name']:t['correctness'] for t in j.get('comparisons',[])}
    runs=[]
    for t in j['runs']:
        s=t.get('summary') or {}
        if not s.get('decode_tps'):continue
        runs.append(dict(name=t['name'],depth=s.get('io_depth'),tps=s['decode_tps'],prompt=s.get('prompt_tokens'),ws=s.get('peak_working_set_bytes'),private=s.get('peak_private_bytes'),deviceSystem=(t.get('resources') or {}).get('systemDiskReadBytes'),exact=pairs.get(t['name'],{}).get('byteIdentical')))
    for g in agg['groups']:
        if g['report']!=path.name: continue
        a=[t for t in runs if t['depth']==g['ioDepth'] and t['name'].startswith('stream')]
        assert len(a)==g['completedRepetitions'] and all(t['exact'] for t in a)
        for k,key in [('tps','decodeTokensPerSecond'),('ws','peakWorkingSetBytes'),('private','peakPrivateBytes')]:
            assert abs(st.mean(t[k] for t in a)-g[key]['mean'])<1e-4
    out.append(dict(file=path.name,host=env['hostId'],model=env['model'],bytes=env['modelBytes'],cache=j['cacheMiB'],policy=j['policy'],tokens=j['gen'],status=j['status'],verifiedAggregate=bool(expected),runs=runs))
print(json.dumps(out,indent=2))
