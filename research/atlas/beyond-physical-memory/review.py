"""Generate a static, opt-in feasibility report for local review. No model loading."""
import sys,html,csv,json,platform,statistics as st
from pathlib import Path
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from studio import review
def generate():
 if '--enable' not in sys.argv or platform.node().upper()!='SERVER-OAH':raise SystemExit('offline viewer disabled')
 rows=list(csv.DictReader(open(base/'metrics.csv',encoding='utf8')))
 def get(tag):
  x=next(r for r in rows if r['tag']==tag)
  v=review(base/'raw'/x['receipt'],True)
  if not v['evidence'] or v['inference']!='unchanged' or v['evidence']['liveEligible']:raise ValueError(tag)
  return v['evidence']
 large=[get('BF16-'+t) for t in ('0L','0M','1L','1M')]
 large.extend([get('wide-0'),get('wide-1')])
 for i in range(5):
  for arm in ['off','online','frozen']:get(f'live-{i}-{arm}')
  for b in [8,64]:
   for m in 'AL':get(f'speed-{i}-{b}-{m}')
 small=[get('pair'+str(i)+arm) for i in range(5) for arm in ['A','L']]
 qa=[get(x['tag']) for x in rows if x['tag'].startswith('eval-sparse-')]
 q4=[get(x['tag']) for x in rows if x['tag'].startswith('eval-qmoe-')]
 stage=[get(x['tag']) for x in rows if x['tag'].startswith('paced-endurance-')]
 hardware=json.loads((base/'hardware.json').read_text('utf-8-sig'))
 source='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>ATLAS | Studio offline review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f7;color:#163246;font:16px/1.52 "Segoe UI",sans-serif}main{width:min(1040px,93%);margin:32px auto}header{padding:32px;background:#0d3044;color:white;border-radius:14px}small{letter-spacing:1.6px;font-weight:600}h1{font-size:clamp(28px,4vw,44px);line-height:1.12;max-width:780px;margin:20px 0}header p{color:#c3e4ea}section,details{background:white;border:1px solid #d7e1e6;border-radius:12px;padding:22px;margin:14px 0}h2{font-size:21px;margin:0 0 14px}.row{display:grid;grid-template-columns:1fr 1fr;gap:14px}.row section{margin:0}strong{font-size:31px;display:block;color:#006557}.flag{background:#ffe7bb;color:#704111;padding:5px 11px;font-size:13px;font-weight:700;border-radius:5px;display:inline-block}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{text-align:right;border-bottom:1px solid #ddd;padding:9px}td:first-child,th:first-child{text-align:left}th{color:#536775;font-size:14px}summary{cursor:pointer;font-weight:600}footer{margin:24px 0;color:#556773}article{overflow-x:auto}.bar{background:#067668;height:14px;display:inline-block;margin:0 7px 0 0;border-radius:3px}p:last-child{margin-bottom:0}@media(max-width:720px){.row{grid-template-columns:1fr}section,header{padding:16px}td,th{font-size:13px}}</style>
<main><header><small>NEXUSLLM STUDIO &nbsp; / &nbsp; ATLAS &nbsp; / &nbsp; OFFLINE REVIEW</small>
<h1>Large model inference on a 32 GiB desktop</h1><span class="flag">Experimental only · Keep stock inference</span>
<p>SERVER-OAH &nbsp; · &nbsp; Intel Core i5-12500 &nbsp; · &nbsp; Windows 11 Pro &nbsp; · &nbsp; Samsung 860 QVO &nbsp; · &nbsp; CPU only</p></header>'''
 source+=f'''<section><h2>Model capacity</h2><strong>{large[0]['ratio']:.3f}× installed RAM</strong>
 <p>Qwen3 30B A3B BF16 reached both shards across all 48 layers. The two answers agreed across mapped and paced direct access. Both paths share one CPU implementation.</p>
 <div><span class="bar" style="width:70%"></span>56.89 GiB tensors</div>
 <div><span class="bar" style="width:39.38%;background:#507591"></span>32 GiB installed</div>
 <p>Peak worker memory excludes the full Windows cache. Mapped views can reuse physical pages.</p></section>
 <section><h2>Time to return one answer</h2><article><table><tr><th>Prompt and path</th><th>Wall s</th><th>Drive GB</th><th>Peak WS GiB</th><th>Min available¹ GiB</th></tr>'''
 for label,x in zip(['Sum · mapped','Sum · paced direct','Age order · mapped','Age order · paced direct','Sum · wider mapped','Age order · wider mapped'],large):
  source+=f"<tr><td>{label}</td><td>{x['seconds']:.2f}</td><td>{x['deviceReadBytes']/1e9:.2f}</td><td>{x['peakWS']/2**30:.2f}</td><td>{x['minimumAvailable']/2**30:.2f}</td></tr>"
 source+='''</table></article><p>¹ Windows available physical memory includes reclaimable pages. Drive reads include other services. Wider runs used a 32-token batch and 1280 MiB pool. Their order and cache state limit attribution. One unpaced direct attempt stopped at the storage threshold. Each successful answer comprised one content token and an end token. Two correct answers do not establish general reasoning ability.</p></section>'''
 source+=f'''<div class="row"><section><h2>Stock comparison on OLMoE</h2><strong>{st.mean(x['seconds'] for x in small[::2]):.2f} vs {st.mean(x['seconds'] for x in small[1::2]):.2f} s</strong>
 Mean stock mmap versus mapped ATLAS over five prompts. Stock was faster in every block. The first block was interrupted and one of five token streams differed in the original comparison.</section><section><h2>OLMoE output quality</h2><strong>{sum(x['matchedAnswers'] for x in qa)} / {len(qa)} exact</strong>
 104 responses reached their cap. With longer prompts and 160 generated tokens available, four of twelve diagnostic answers matched the marked target. Scores combine formatting and reasoning.</section></div>'''
 source+=f'''<section><h2>What changed with matched CPU kernels</h2><p>Matching the llamafile setting restored exact logits on 10 of 10 pairs. At batch 64 the average times were 1.555 s for stock and 2.682 s for ATLAS. Stock remained faster. On the same frozen quality tasks, Qwen Q4 returned {sum(x["matchedAnswers"] for x in q4)} exact answers from {len(q4)} graded requests. Those scores describe Q4, not BF16.</p>
 <h2>Would predictive reading help?</h2><p>Leave it disabled. Online prefetch correctly anticipated 561 of 929 uses but wasted 1.399 GB. All 15 outputs and logits matched the reference.</p><article><table><tr><th>Five requests</th><th>Wall s</th><th>Drive GB</th></tr>'''
 for arm in ['off','frozen','online']:
  trials=[get(f'live-{i}-{arm}') for i in range(5)]
  source+=f'<tr><td>{arm.title()}</td><td>{sum(v["seconds"] for v in trials):.3f}</td><td>{sum(v["deviceReadBytes"] for v in trials)/1e9:.3f}</td></tr>'
 source+='</table></article></section>'
 source+='<section><h2>Reliability</h2>'
 for a in stage:source+=f"<p>OLMoE · {a['requests']} requests in {a['seconds']/60:.1f} minutes, one worker, eight-second cadence.</p>"
 source+='<p>The oversized model has no hour-long validation. No live model is eligible here.</p></section>'
 source+='''<details open><summary>Criteria for a future Studio trial</summary>
 <ul><li>Require identical model and backend fingerprints, supported CPU features, storage counters, dynamic reserve and current disk health.</li>
 <li>Resolve token drift. Match an independent reference on frozen tasks. Confirm numerical tolerances before testing.</li>
 <li>Replicate latency and device savings under matched cache and service conditions. Include usage costs, endurance, user latency limits and safe recovery.</li>
 <li>Keep the stock path as fallback. This report has no launch controls. Close it to return to normal use.</li></ul></details>
 <footer>Mohamed Gad, MSDS · Old Alex Hub, LLC · Orlando, Florida, USA<br>Project ATLAS · Local research draft · No connection to deployed Studio</footer></main></html>'''
 assert 'script' not in source.lower() and 'http://' not in source and 'https://' not in source and 'C:\\' not in source
 (base/'Studio-Review.html').write_text(source,encoding='utf8')
if __name__=='__main__':generate()

