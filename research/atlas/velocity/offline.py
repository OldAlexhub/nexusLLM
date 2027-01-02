import json,csv,html,platform
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
x=json.loads(Path('observations.json').read_bytes())
doc="""<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>ATLAS Velocity • Studio review</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1080px;padding:44px 5vw 80px;font:17px/1.55 system-ui;color:#173248;background:#f7fafc}
header{color:#126a65;font-weight:700;letter-spacing:2px;font-size:14px}h1{font-size:clamp(34px,5vw,54px);line-height:1.03;margin-bottom:24px;letter-spacing:-1.7px}h2{font-size:24px;letter-spacing:-.4px;margin:36px 0 12px}p{max-width:80ch}strong{color:#11675d}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:16px;margin-top:34px}
article{background:#12344a;color:#fff;padding:20px 23px;border-radius:12px;font-size:14px}article b{display:block;font:600 32px/1.45 system-ui;color:#94e5d3}aside{padding:16px 20px;background:#e3f4ef;border-left:5px solid #14766b}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{padding:11px 8px;border-bottom:1px solid #c6d7dd;text-align:right}th:first-child,td:first-child{text-align:left}div{overflow:auto}small{color:#496173}footer{margin-top:40px;border-top:1px solid #c6d7dd;padding-top:15px}
</style><header>ATLAS &nbsp; / &nbsp; VELOCITY &nbsp; · &nbsp; OFFLINE STUDIO REVIEW</header>
<h1>Keep the stock backend</h1>
<aside>Use the request timing reader in offline reviews. No model switch, live prefix cache, speculation or precision change is eligible. All experimental options default to off.</aside>
<section><article>Installed RAM<b>32 GiB</b>CPU only · i5-12500</article><article>BF16 tensor payload<b>56.89 GiB</b>1.778 times RAM</article><article>Best native first content<b>95.34 s</b>One arithmetic question</article></section>
<h2>Where time was saved</h2><div><table><tr><th>Question</th><th>Baseline</th><th>Candidate</th><th>Saved</th></tr>"""
for label,b,a in [('Sum · ordered reads',123.814956,95.3428672),('Age · ordered reads',122.9504419,108.2300891),('Public instruction · restore',274.6957144,113.2121256)]:
 doc+=f'<tr><td>{label}</td><td>{b:.2f} s</td><td>{a:.2f} s</td><td>{b-a:.2f} s</td></tr>'
doc+='</table></div><small>Native clock before first content. Historical and fresh controls differ. Cache state was uncontrolled.</small>'
for key,title in [('prefix','One fixed public header'),('generation','Longer generation'),('endurance','Worker stability'),('failure','Guard history'),('quality','Answer quality')]:
 doc+='<h2>'+title+'</h2><p>'+html.escape(x[key])+'</p>'
doc+='<h2>What Studio could show</h2><p>The diagnostic tap distinguishes first screen delta, native first content, total duration and post-first throughput. An event chunk may contain several tokens. The tap omits token speed unless a validated request-scoped trace is available. It discards message text. Missing evidence or insufficient headroom leaves stock behavior in place.</p><h2>Review conditions</h2><p>Require independent output verification, replicated speed gains, quality parity, guarded endurance and operator approval before considering a deployment. For reproducibility see STUDIO_HANDOFF.md, runs.csv, prefix-audit.json and the research report in the evidence package.</p><footer>Mohamed Gad, MSDS · Old Alex Hub, LLC · Research draft · Offline snapshot</footer></html>'
Path('Studio-Review.html').write_text(doc,'utf8')
