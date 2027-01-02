import sys,platform,json,csv,statistics as st,html,hashlib
from pathlib import Path
assert platform.node().upper()=='SERVER-OAH'
sys.path.insert(0,'.')
from analysis import rows,write
from methods import doc
def data(n):return list(csv.DictReader(open(n+'.csv',encoding='utf8')))
def num(x,k):return float(x[k])
R={x['tag']:x for x in data('runs')}
D={d['tag']:d for p,d in rows()}
quality=data('grades')
for x in quality:
 m=x['tag'].split('-')[1];i=int(x['tag'].split('-')[-1])
 if i==13:y='manual essay'
 elif x['passExact']=='True':y='exact'
 elif x['status']=='limit':y='unfinished'
 elif i in ([0,8] if m=='sparse' else [1,5]):y='format'
 else:y='incorrect'
 x['review']=y
write('quality-review',quality)
assert sum(x['review']=='exact' for x in quality)==7
g=data('generation'); ext=data('long-generation') if 'longSession' in D else []
latest=ext or g
top=max(g+ext,key=lambda r:num(r,'postFirstTPS'))
best=num(top,'postFirstTPS')
k='longSession' if ext else 'progress'
s=D[k];dur=s['duration'];total=sum(int(x['n']) for x in latest)
active=sum(num(x,'activeSec') for x in latest)
read=s['device']['read_bytes']/1e9
nonstop=sum(int(x['n'])-1 for x in latest)
post=nonstop/sum((int(x['n'])-1)/num(x,'postFirstTPS') for x in latest)
mins=dur/60
peak=num(R[k],'peakWS')/2**30
density=read/total
duration=f'{dur:.2f} s ({mins:.2f} min)'
stable=f'{len(latest)} complete requests and {total} content tokens over {duration}'
limits='The session passed 15 minutes.' if dur>=900 else 'The session did not reach 15 minutes.'
newframe=(f"The separate 64-first session produced {int(ext[0]['n'])} content tokens on its first request, with {num(ext[0],'firstFromLaunch'):.2f} seconds from launch to first content, {num(ext[0],'wall'):.2f} seconds to frame completion and {num(ext[0],'postFirstTPS'):.3f} content tokens per second after the first." if ext else 'There was no completed 64-token frame in the first two studies.')
bestline=f"The highest observed post-first average was {best:.3f} content tokens/s on a {int(top['n'])}-token answer. That request averaged {num(top,'overallTPS'):.3f} tokens/s including prompt work."
failure='The first saturation worker stopped on signal-lock contention at 669.55 seconds. The publisher now prepares its temporary payload before taking the mutex. The 500 ms lock deadline and three-second freshness rule are unchanged. A separate worker completed 56 tokens over 674.61 seconds, stopping before the next projected frame exceeded its allowance.'
prefix='On a different question with a fixed public header, restoring 32 tokens cost 1.334 ms. First content took 113.21 seconds versus 274.70 fresh. Construction had cost 145.45 seconds. All 18,824 reconstructed expert selections and the complete logit digest agreed. The routing probabilities were unavailable. Same-worker warmth also changed.'
spec='Greedy suffix lookup [4] accepted eight of 18 proposals on a copy task. Time increased from 3.418 to 3.599 seconds. Saved logits agreed. A list produced no proposals. No oversized gain was established.'
control='The bounded online thread rule [14] took 29.00 versus 52.90 seconds frozen. The first frozen process incurred 3.96 GB of reads. The remaining six pairs took 25.56 versus 22.34 seconds, reversing the ordering. No adaptation benefit is established.'
traffic=f'The latest worker observed {read:.2f} GB of whole-drive reads, or {density:.3f} GB per useful token including prompts. The peak process working set was {peak:.2f} GiB. Shared cache pages prevent assigning the full device total to that process.'
observations=dict(abstract=f'{bestline} On a fitting model, conventional execution remained faster. I recommend keeping current Studio behavior and using the new diagnostics offline.',prefix=prefix,generation='The fresh progressive worker used a public even-number list and a new context on each request. Its caps of 8, 16 and 32 produced post-first rates of 0.107, 0.147 and 0.223 tokens per second. '+newframe,endurance=f'The latest continuous worker recorded {stable}. {limits} Its average rate was {post:.3f} after first tokens and {total/dur:.3f} across the whole session. None of these runs establishes hour-long operation.',failure=failure,traffic=traffic,speculation=spec,controller=control,quality='On 13 frozen short tasks, Qwen3 Q4 matched seven and OLMoE matched none. Three and nine responses respectively reached the 48-token cap. Each model supplied two additional completed answers containing the right result in the wrong format. None earned exact credit. These are distinct fitting models with different tokenizers.',essay='The essay requested 70 to 100 words. Q4 stopped at 92 words and covered density and insulation, with an imprecise description of freezing. OLMoE was cut off at 171 words. I kept this manual assessment separate from short-answer scoring. Neither test measures the quality of the oversized model.')
Path('observations.json').write_text(json.dumps(observations,indent=1))
tbl='| Worker | Cap | Content | First from frame s | Second s | Frame s | After first tok/s | Median tok/s | p95 gap s | GB/token | CPU s/token |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
for label,z in [('Progressive',g),('64 first',ext)]:
 for x in z:
  tbl+=f"\n| {label} | {x['cap']} | {x['n']} | "+' | '.join(f"{num(x,j):.3f}" for j in ['firstFromFrame','secondFromFrame','wall','postFirstTPS','medianTPS','p95sec','GBperToken','cpuPerToken'])+' |'
doc('OVERSIZED_ENDURANCE','BF16 stability and useful content',f'''
{failure} The first three frames of the interrupted study have complete saved checksums, verified separately in all-frames.csv. There was no content marker from the incomplete fourth request. A timeout indicates a failure to obtain the lock. Whether write latency, contention or scheduling dominated the delay cannot be proved. The original implementation held it while preparing and writing the file. guard-tests.json reports 1,500 concurrent publications and 3,876 reads after the fix. Forced contention stopped a reader after 515 ms. Malformed, absent, future, stale, wrong-key and inactive signals were rejected.

{newframe} The new study uses a distinct identifier. Short frames use the same natural list with a declared cap, fresh KV, persistent descriptors, pooled bindings and no added sleep between questions. The 305 MB/s demand controller still meters projection reads. This is a back-to-back guarded workload, not unrestricted SSD saturation. All recorded rates exclude end markers. Launch-to-signal times are available in generation.csv and long-generation.csv where applicable. Signal times include operating-system dispatch. The workload repeats one list and does not establish performance on free-form dialogue.

{tbl}

At 900 seconds the separate longSession worker had four completed requests and 88 emitted tokens. The final total includes the fifth request, already in flight at that checkpoint. The latest separate process logged {stable}. {limits} Native evaluation intervals sum to {active:.2f} seconds, leaving {dur-active:.2f} seconds for startup, framing, serialization, checkpoints, teardown and other unpartitioned time. This residual cannot be called idle time. Intentional inter-request idle time was zero. {traffic} Whole-session throughput was {total/dur:.4f} content tokens/s. Across within-answer intervals the pooled rate was {post:.4f} tokens/s. The observed CPU use, faults, mapped-page sampling, private memory, slot reuse, active times and device samples are in generation.csv, long-generation.csv, runs.csv and the raw evidence. OS processes and background activity varied. No direct temperature history is available.

Private end samples moved from {num(latest[0],'privateEnd')/2**20:.2f} to {num(latest[-1],'privateEnd')/2**20:.2f} MiB. The frames used different caps and changing cache history. No leak or degradation verdict follows from this small sample. Do not concatenate separate sessions. Long-run reliability of 99 percent is unproven. The 30-minute attempt stopped early, the hour exceeded the initial projection and the higher 128 and 256 generation caps remain unmeasured. No historical OLMoE frames count toward these durations.
''')
answers=[
'The archived sum replay used 121.922 s for prompt evaluation including 108.603 s in expert matrix segments. Mapped page waits, CPU work and synchronization overlap there. The exact partition of the earlier age run is unavailable. See LATENCY_BREAKDOWN.md.',
'Sequential active reads reached 465.47 MB/s, original expert reads 431.84 MB/s. At the sustained 400 MB/s guard, 25.20 GB of uncached expert rows imply about 63 s. One decode traversal references 3.624 GB before reuse. See HARDWARE_PERFORMANCE_LIMITS.md.',
'The fastest verified archived-question result was the ordered sum, 95.34 s to native first content and 109.26 s to exit. No BF16 interactive target was reached. See raw/demand.json.',
bestline+f' Latest pooled post-first rate {post:.3f}, whole session {total/dur:.3f}. See OVERSIZED_ENDURANCE.md.',
traffic+' See runs.csv and generation.csv.',
'The fixed public prefix showed the largest observed first-content reduction, 161.48 s. Across unrelated original tasks single-lane projection staging improved both observations. Neither estimate is causal. See STORAGE_SCHEDULING.md.',
'No reliable benefit. The verified OLMoE copy pilot took 3.599 s enabled and 3.418 s disabled. Oversized speculation is unresolved. See speculation.csv.',
'Unproven. The worst held-out projection error exceeded the 2.5 percent target. No mixed model was qualified. See ADAPTIVE_PRECISION.md.',
'No. Stock OLMoE averaged 1.740 s, bound 3.873 s. All ten pairs matched, with no eligible stock BF16 reference. See paired.json.',
'Partially. All 288 sampled scalar projections passed. Independent end-to-end BF16 validation remains open. See dots.csv.',
'No hour was demonstrated. The latest run recorded '+stable+'. '+limits+' See OVERSIZED_ENDURANCE.md.',
'No defensible advantage. The raw online lead reversed without the first slow frozen request. See COMPUTATIONAL_REUSE.md and policy.json.',
'Unresolved. Public GGUF headers were verified for three larger families. Architecture and acquisition gates prevented execution. See LARGER_MODELS.md.',
'No larger-model comparison exists. Fitting Q4 matched 7/13 and OLMoE 0/13. See quality-review.csv.',
'Keep current stock routing. Use offline timing diagnostics with validated traces. No live model change qualifies. See STUDIO_HANDOFF.md.',
'For exact research use the verified BF16 files, batch 32, 1280 MiB, four CPU threads, bounded confirmed-demand staging and all original reserves. Keep ordinary mapping and fresh-worker controls. See REPRODUCIBILITY.md.',
'A reproducible single-host case study of demand grouping, public-prefix reuse and negative controls. No first-in-field claim. See PRIOR_ART.md.',
'No. Replication, independent validation and author review remain necessary. See PUBLICATION_READINESS.md.',
'Cache attribution, generalization, per-kernel waits, model-level quality parity, thermal history and longer stability remain open. See LIMITATIONS.md.',
'Prioritize independent layer outputs and randomized warm-state controls. Then measure repeated useful work per retrieved byte with a lossless packed slice and held-out multi-token tasks. See SCIENTIFIC_CONTRIBUTION.md.']
summary='''# ATLAS Velocity on SERVER-OAH

**Mohamed Gad, MSDS**  
Old Alex Hub, LLC · Orlando, Florida, USA

The 56.89 GiB BF16 model ran on 32 GiB of installed RAM. Ordering confirmed expert demand shortened first content on both archived questions. The fastest was 95.34 seconds. Practical conversational speed remains out of reach on these tests. The best measured use of shared public state applies to one fixed header. All production changes remain disabled.

## Before and after

| BF16 test | Earlier first s | New first s | Earlier wall s | New wall s | Earlier drive GB | New drive GB |
|---|---:|---:|---:|---:|---:|---:|
| Sum, mapped to ordered | 123.81 | 95.34 | 134.04 | 109.26 | 29.78 | 25.08 |
| Age, mapped to ordered | 122.95 | 108.23 | 134.18 | 122.11 | 30.86 | 30.94 |
| Same second sum, fresh to restored | 274.70 | 113.21 | 288.70 | 119.87 | 53.70 | 21.77 |

Earlier results are historical, except the fresh prefix control. First time uses the native clock. Wall includes process exit for isolated runs and a frame interval for the reused worker. Whole-drive reads include other services. Prefix creation cost 145.45 s on the first request. Shared warmth and order are confounded. The fresh and restored route traces differ in length. Reconstructing the 48 skipped groups yielded zero mismatches in 18,824 ordered selections. Probabilities were unavailable.

[Worker measurements](runs.csv) · [Request timings](requests.csv) · [Progressive generation](generation.csv) · [64-token session](long-generation.csv) · [Checkpoints](long-checkpoints.csv) · [Prefix audit](prefix-audit.json) · [Short-answer evidence](quality-review.csv) · [Offline Studio review](Studio-Review.html) · [Full paper](VELOCITY.pdf)

Evidence paths below refer to the research/atlas/velocity directory of the evidence archive. Historical wide receipts are in its sibling beyond-physical-memory/raw directory.

## Twenty executive findings

'''
body=summary+'\n\n'.join(str(i)+'. '+x for i,x in enumerate(answers,1))+'\n\n## Continuous generation\n\n'+tbl+'\n\nFull timings and matching controls are in OVERSIZED_ENDURANCE.md. Raw process measurements are in raw/. This is a research draft.\n'
Path('VELOCITY_RESEARCH_REPORT.md').write_text(body,'utf8')


