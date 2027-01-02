"""Generate the public summary from validated checkpoints only."""
import sys,csv,json,platform,statistics as st
from pathlib import Path
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
def read(n):return list(csv.DictReader(open(base/(n+'.csv'),encoding='utf8')))
data=read('metrics');r={x['tag']:x for x in data}
qa=read('quality');q=[x for x in qa if x['tag'].startswith('eval-qmoe-')]
target={x['tag'].replace('eval-sparse-',''):x for x in qa if x['tag'].startswith('eval-sparse-')}
assert len(target)==110 and all(x['exact']=='0' for x in target.values())
for x in q:assert x['tag'].replace('eval-qmoe-','') in target
eq=read('equivalence')
assert len(eq)==50 and sum(x['ids']=='True' for x in eq)==44 and sum(x['digest']=='True' for x in eq)==20
assert all(x['logits']=='True' for x in read('matched-speed')) and len(read('matched-speed'))==10
assert all(x['logits']==x['ids']==x['routes']=='True' for x in read('live')) and len(read('live'))==15
entries=[('BF16-0L','Sum, mapped'),('BF16-0M','Sum, paced direct'),('BF16-1L','Age ordering, mapped'),('BF16-1M','Age ordering, paced direct'),('wide-0','Sum, wider mapped'),('wide-1','Age ordering, wider mapped')]
def one(x):return json.loads((base/'raw'/x['receipt']).read_bytes())['events'][0]
for j in range(2):
 a,b=one(r[f'BF16-{j}L']),one(r[f'wide-{j}'])
 assert a['digest']==b['digest'] and a['result']['ids']==b['result']['ids'] and b['correct']
s=['# Project ATLAS results on SERVER-OAH','**Mohamed Gad, MSDS**  \nOld Alex Hub, LLC  \nOrlando, Florida, USA',
'## Capacity demonstrated on two questions',
'A 30.53 billion parameter Qwen3 BF16 model produced correct answers on a 32 GiB CPU-only PC. Its 61,089,832,960 tensor bytes equal **1.777948 times installed RAM**. I confirmed both shard checksums, observed all 48 layers, and verified agreement between two storage methods. The practical boundary was latency. Even the quickest attempt took more than two minutes to return one content token and an end token.',
'## Six successful runs with the oversized model']
t=['| Request and evidence | Wall s | First token s | Decode tokens/s | Peak WS GiB | Private peak MiB | Drive GB read | Drive GB written |','|---|---:|---:|---:|---:|---:|---:|---:|']
for k,label in entries:
 x=r[k]
 t.append(f"| [{label}](raw/{x['receipt']}) | {float(x['seconds']):.2f} | {float(x['TTFTms'])/1000:.2f} | {float(x['decodeTPS']):.3f} | {float(x['peakWSMiB'])/1024:.3f} | {float(x['peakPrivateMiB']):.1f} | {float(x['readGB']):.3f} | {float(x['writeGB']):.3f} |")
s+=['\n'.join(t),'A seventh attempt, [unpaced direct](raw/BF16-0M.json), stopped at the sustained disk threshold. It contributed no answer or performance estimate. The table includes all successful trials. The 780-second timeout was not reached. Mapped and direct use batch 4 and 512 MiB. Wider uses batch 32 and 1280 MiB. The order was fixed and caches were left intact.',
'## Answers to the research questions']
scores=f"Qwen3 Q4 matched {sum(int(x['exact']) for x in q)} of {len(q)} graded prompts, while OLMoE matched zero on the same 110 prompts." if q else 'OLMoE matched zero of 110.'
facts=[
'Yes. Genuine sparse execution exceeded installed memory, including the 1.5 times stretch threshold. This is a capacity finding on this server.',
'Qwen3 30B A3B BF16 was the largest successful model. Both files together occupy 61,095,803,424 bytes. The [manifest](candidate.json) separates the payload from file metadata.',
'The ratio is 1.777948 using two 17,179,869,184-byte modules. The smaller Q4 payload gives 0.540. Windows reports 34,033,348,608 usable bytes. See [hardware](hardware.json).',
'The table gives worker peaks. On the first run, system available memory fell from 19.18 to 15.81 GB. Reclaimable file pages, overlapping views and other processes preclude a single exact model-only physical footprint.',
f"The first mapped sum observed 30.659 GB of device reads and direct observed 53.198 GB. Across the six successes the whole drive read {sum(float(r[k]['readGB']) for k,_ in entries):.3f} GB. Whole-drive bytes cannot be assigned exclusively to the model.",
'The first mapped sum requested 51.754 GB of logical expert payload and recorded no application cache hits. The difference from drive reads is consistent with file reuse and partial access. Windows cache contribution is not identifiable exactly. See [cache accounting](FILE_CACHE_ISOLATION.md).',
'Stock was faster on OLMoE. On OLMoE with matched kernels, stock mmap averaged 1.873 versus 3.791 seconds at batch 8 and 1.555 versus 2.682 at 64. All ten pairs matched logits. There was no admissible stock BF16 baseline. See [paired speeds](matched-speed.csv).',
'No. Online prefetch increased whole-drive reads by 1.381 GB across five prompts and wasted 1.399 GB of aligned speculative I/O. All fifteen reference checks passed. See [live results](live.csv).',
'No live benefit. Online and frozen both used 561 of 929 speculative fetches. Online took 124.085 seconds, frozen 123.380 and disabled 119.609. Keep prefetch off.',
'Decode rates are in the table. Their two-token numerator includes the stop token. The entire turn delivered fewer than 0.008 content tokens/s. No practical one-token-per-second BF16 result.',
scores+' Two correct BF16 answers do not establish broader reasoning ability. The [diagnostic](diagnostics.csv) separates selected format, reasoning and generation-limit failures.',
'Limits include storage bandwidth, shared RAM, file-cache turnover and the CPU kernel. Changing the kernel switch alone changed the Arabic sequence. The original exposure, corrected controls and byte audit appear in [kernel evidence](kernel-comparison.csv).',
'The verified tensor count, observed execution and exact comparisons are direct measurements. Five pairs permit a smallest two-sided exact sign-flip p of 0.0625. No statistically established acceleration. The first block was interrupted. The four remaining original pairs still favored stock by 2.257 seconds on average. See [statistics](statistics.csv) and [follow-up](follow-statistics.csv).',
'A defensible contribution is a Windows replication with a negative predictive-read result and a controlled kernel-fidelity diagnosis. The [prior-art review](PRIOR_ART.md) precludes a claim of first SSD-backed inference.',
'No. This is a research draft. Independent BF16 correctness, true cache attribution, more prompts and replications are needed. See [readiness](PUBLICATION_READINESS.md).',
'Open questions include sustained oversized use, cold-state latency, independent reference outputs, thermal telemetry, cross-host replication and reliable quality grading. The 113- and 450-request [endurance runs](ENDURANCE.md) used OLMoE, with eight-second spacing and two repeated inputs. Neither validates hour-long BF16 operation.']
s.extend(f'{i}. {v}' for i,v in enumerate(facts,1))
s+=['## Integration decision','Keep the stock Studio backend. Use the [offline reviewer](Studio-Review.html) to inspect the evidence. The matched build corrects arithmetic in the tested OLMoE cases. The two faster BF16 follow-ups changed pool size, cache conditions and batching. No inference feature qualifies for production. See [integration notes](STUDIO_INTEGRATION.md).',
'## Evidence map','[Run-level table](metrics.csv) · [Guard and interruption record](failures.csv) · [Experimental design](EXPERIMENTAL_DESIGN.md) · [Reproduction instructions](REPRODUCIBILITY.md) · [Manuscript](ATLAS.md) · [Oversized model](PHYSICAL_MEMORY_BARRIER.md) · [Live policy](LIVE_PREFETCH.md) · [Scoring](INTELLIGENCE_EVALUATION.md)']
(base/'RESEARCH_REPORT.md').write_text('\n\n'.join(s)+'\n','utf8')


