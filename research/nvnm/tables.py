"""Generate the measured appendix. No fitted or synthetic results in the trial table."""
from pathlib import Path
import json,sys

def show(x,s=1):
    return '—' if x is None else f'{x/s:,.2f}'

def appendix(root):
    study=json.loads((root/'study.json').read_bytes())
    lines=['# Phase 1 measurements · '+study['hardware']['host'],'',
        'Fresh processes, no forced cache flush. Each row uses the median of completed trials. The range in brackets is an approximate 95% interval for the **mean** when n ≥ 5. A dash means unavailable or inapplicable. See [design](../../../docs/NVNM_EXPERIMENT_DESIGN.md) for scope and denominators.','',
        '| Cell | n | Tokens/s | Mean [interval] | First token ms | Load ms | Prompt tokens/s | Peak WS MiB | Private commit MiB | Device read MiB/token |',
        '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
    for k,v in sorted(study['groups'].items()):
        if k.startswith('quality'):continue
        group,m,mode,policy,cap,q,t,ctx,batch,n,task=k.split()
        title=f'{group} {m} {mode} {policy} {cap}M q{q} t{t} c{ctx} b{batch} n{n}'
        rate=v['tps'];iv=rate['ci95']
        band=show(rate['mean'])+(' ['+', '.join(show(x) for x in iv)+']' if iv else '')
        values=[show(v[a]['median'],scale) if v[a] else '—' for a,scale in [('ttft',1),('load',1),('promptTps',1),('peakWS',2**20),('peakPrivate',2**20),('deviceReadPerToken',2**20)]]
        lines.append('| '+' | '.join([title,str(rate['n']),show(rate['median']),band,*values])+' |')
    lines.extend(['','M denotes cache MiB. q denotes queue depth, t threads, c context length, b batch size and n generated tokens in the cell name. The count column denotes completed trials.','','## Matched quality cases','',
      '| Model | Completed | Correct | Worker seconds | Correct/hour |','|---|---:|---:|---:|---:|'])
    for m,q in study['pairedQuality'].items():
        lines.append(f"| {m} | {q['n']} | {q['correct']} | {show(q['seconds'])} | {show(q['correctPerHour'])} |")
    lines.extend(['','## Bandwidth model and write sensitivity','',
        'These projections are hypothetical. The whole device was shared. Small system write deltas extrapolated over long periods are particularly noisy. These are host traffic scenarios, never estimated NAND writes or a lifetime forecast. The proxy uses an optimistic bulk read rate and includes the prompt in the bytes-per-token denominator.','','| Model | Mode | S/B t/s | Ideal overlap proxy | Error % | 1h GiB | 8h | 24h | 30d continuous |','|---|---|---:|---:|---:|---:|---:|---:|---:|'])
    for e in study['estimates']:
        m,mode=e['group'].split()[1:3];w=e['projectedSystemHostWriteGiB'] or {}
        values=[m,mode,show(e['ioCeiling']),show(e['overlapProxy']),show(e['errorFraction'],.01),*[show(w.get(h)) for h in ('1','8','24','720')]]
        lines.append('| '+' | '.join(values)+' |')
    lines.extend(['','## Controlled read probe','',
        'A synthetic in-memory SQLite indexed list query and JSON serialization were sampled every 25 ms. Times in milliseconds include scheduling. This is a local responsiveness proxy. No live server operations were run.','','| Condition | Repetition | Median ms | p95 ms |','|---|---:|---:|---:|'])
    for r in study['responsiveness']:
        label=r['mode']+(' (refused)' if r.get('reason') else '')
        lines.append(f"| {label} | {r['trial']+1} | {show(r.get('median'))} | {show(r.get('p95'))} |")
    return '\n'.join(lines)+'\n'

if __name__=='__main__':
    root=Path(sys.argv[1] if len(sys.argv)>1 else 'benchmarks/results/nvnm')
    (root/'measurements.md').write_text(appendix(root),encoding='utf8')
