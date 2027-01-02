from pathlib import Path
import os,platform,csv,json,statistics as st,textwrap
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
base=Path(__file__).resolve().parent
os.chdir(base)
import docx
from docx.shared import Pt,Inches,RGBColor
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import simpleSplit
from pypdf import PdfReader
from PIL import Image,ImageDraw,ImageFont
title='Storage backed expert inference on a shared Windows server'
author='Mohamed Gad, MSDS'
org='Old Alex Hub, LLC     /     Orlando, Florida, USA'
meta=json.loads(Path('../adaptive-residency/publication.json').read_bytes());meta['title']=title
Path('publication.json').write_text(json.dumps(meta,indent=2))
for name in ('ATLAS.bib','CITATION.cff'):
 s=Path('../adaptive-residency',name).read_text('utf8').replace('Expert residency and file-cache effects in CPU mixture-of-experts inference',title).replace('Gad2027AtlasServer','Gad2027AtlasBPM')
 Path(name).write_text(s,'utf8')
def table(fn):return list(csv.DictReader(open(fn+'.csv',encoding='utf8'))) if Path(fn+'.csv').exists() else []
data=table('metrics');qa=table('quality');q=[x for x in qa if x['tag'].startswith('eval-sparse-')];q4=[x for x in qa if x['tag'].startswith('eval-qmoe-')];e=table('equivalence');stats=table('statistics');pred=table('prediction')
r={x['tag']:x for x in data}
first=[r['pair0'+m] for m in 'BHM']
def val(x,k):return float(x[k])
def summary(x):
 return f"{x['tag']} took {val(x,'seconds'):.2f} s, with {val(x,'readGB'):.4f} GB of drive reads, {val(x,'decodeTPS'):.2f} decode tokens/s and {val(x,'peakWSMiB'):.0f} MiB peak working set."
def sums(rows,k):return sum(int(x[k] or 0) for x in rows)
def save(name,lines):
 Path(name+'.md').write_text('# '+name.replace('_',' ').title()+'\n\n'+'\n\n'.join(lines)+'\n','utf8')
capacity=['Two 16 GiB modules establish the denominator of 34,359,738,368 bytes. Windows exposes 34,033,348,608 bytes. The available subset changes with concurrent Nexus service use. A smaller application cache does not establish a capacity gain.',
'The two Qwen3 30B A3B BF16 shard headers declare 579 tensors, including three expert projections at each of 48 layers. Eight of 128 experts activate per token per layer. The files total 61,095,803,424 bytes. Tensor payload is 61,089,832,960 bytes (1.778 times installed RAM), including 3,107,774,464 shared bytes. The 512 MiB pool plus 1,536 MiB allowance raises the incremental admission requirement to 5,255,258,112 bytes. File identity and full weight verification are separate from header parsing.',
'The Q8 file is only 32,483,932,736 bytes. Even before removing its header it misses the threshold. Q4 has 18,550,716,416 tensor bytes (0.540 times installed), above available RAM in some windows. OLMoE has 4,211,730,432 tensor bytes (0.123 times installed).']
big=[x for x in data if x['tag'].startswith('BF16')]
milestone="The 30.53 billion parameter BF16 model ran above physical memory on CPU. It returned 4 for a sum and Sam for a three-person age ordering. Both answers matched across mapped and paced direct access, including all prompt IDs, generated IDs, recorded routes and serialized logits. Both paths share the same CPU backend. There is no independent full-model BF16 reference."
capacity.extend([milestone,"The first gate saw 11,604,881,408 available bytes against 12,061,927,833 required. It refused admission by 457,046,425 bytes. Normal recovery allowed staging. Both shards were verified against the pinned SHA-256 values. Routing visited 48 layers and the backend recorded 65,808 and 101,580 visits per path on the sum and logic tasks respectively. This is sparse access, not a claim that every weight was read.",
"The first unpaced direct trial was stopped by the 400 MB/s rolling 30-second threshold after about 29 seconds of worker time. The window began before launch. For the two later direct trials a separate native build paced payload issue at 235 MB/s. Neither reached the 780-second timeout. The two rate regimes are not interchangeable."])
for x in big:capacity.append(summary(x))
capacity.append("Every answer contained one content token and one end token. Native decode timing includes both selections and omits prefill. First-token times spanned 137.9 to 385.1 seconds. End-to-end useful speed is one answer divided by wall time. No hour-long oversized run was attempted.")
wide=[]
for i in (0,1):
 if f'wide-{i}' not in r:continue
 row=r[f'wide-{i}'];old=r[f'BF16-{i}L']
 a,b=[json.loads((base/'raw'/v['receipt']).read_bytes())['events'][0] for v in (row,old)]
 wide.append(f"Prompt {i} at batch 32 took {val(row,'seconds'):.2f} s versus {val(old,'seconds'):.2f} s at batch 4. Drive reads were {val(row,'readGB'):.3f} versus {val(old,'readGB'):.3f} GB. Requested expert payload was {a['result']['cache']['useful_bytes']/1e9:.3f} versus {b['result']['cache']['useful_bytes']/1e9:.3f} GB. IDs {'matched' if a['result']['ids']==b['result']['ids'] else 'differed'} and logits {'matched' if a['digest']==b['digest'] else 'differed'}.")
if wide:wide.append("The wider run also increased pool capacity to 1280 MiB so all experts could fit within one layer. This was one later observation per prompt under uncontrolled file cache state. It cannot isolate a batch effect.")
save('PHYSICAL_MEMORY_BARRIER',capacity+wide)
arms=['B uses stock nonmapped loading. H uses a mapped hybrid worker for one request. M uses explicit unbuffered reads with decay. A denotes stock mmap and L mapped decay. All five use a new process per block item, including the H session wrapper. The driver disables warmup and repacking. No production default comparison is implied.',*map(summary,first),
'The initial request asked for the second item in a list. All three generated the same 12 tokens, omitted the required bare answer and reached the limit. H and M agreed on serialized logits. B differed. Digest disagreement proves a byte difference but gives no bound on its magnitude. The first block crosses a workload change, cache warming and a safety interruption.']
arms.extend(["Mapped ATLAS averaged 3.984 seconds versus 1.657 for stock mmap. The five-pair difference was +2.327 seconds (paired t interval +1.535 to +3.118). Excluding interrupted block zero left +2.257 seconds across four uninterrupted blocks. All differences favored stock. Exact two-sided p was 0.0625. The mean drive difference was +1.59 MB, with an interval from -2.00 to +5.18 MB.",
"Stock A and B had identical output IDs and logits in five blocks. L, M and H agreed with one another. L and A matched IDs on four of five and logits on none. The Arabic sequence first diverged at generated token eight. These elapsed times do not establish fidelity-matched superiority.",
"On the first prompt, adding the stock routing callback changed no logits. The ATLAS maximum absolute difference from stock was 2.25943. Swapping only the CPU plugin into the stock stack reproduced the ATLAS logits for both the first and Arabic prompts. On those prompts the independent byte check compared 21.50 and 29.11 GB of bound expert data, including repeated checks, without a mismatch. This isolates a build difference, not its exact numerical cause."])
arms.append('The stock guard counts nearly the full file toward physical and committed memory. File mappings may be clean and discardable. A conservative overestimate is plausible, but a lower safe bound for Qwen has not been validated. No guard was loosened.')
kernels=["I rebuilt the same Alder Lake backend in four configurations, independently switching the llamafile matrix kernel and the ATLAS address lookup patch on or off. I compared active expert binding with a route observer on stock weights. With GGML_LLAMAFILE enabled, both test prompts matched the original stock logits, expert order and IDs in every configuration. With it disabled, both reproduced the old differences even without the patch.",
"With the kernel off, the first logit row differed in both prompts. Peak absolute differences were 2.259 and 3.076 up to and including the first divergent token. Both traces first changed expert order at router group eight and changed the top-eight set at flattened position 100. Each file supplied the same 4,211,730,432 tensor bytes. These results identify the build switch for this CPU and model. They do not identify a faulty arithmetic instruction.",
"After matching kernels, all ten pairs agreed on full logits. At batch 8, stock averaged 1.873 s and ATLAS 3.791 s. At batch 64 they averaged 1.555 and 2.682 s. The wider batch was quicker within ATLAS. It did not beat stock. These follow-ups were exploratory and ordered by batch."]
save('LLAMA_CPP_COMPARISON',arms+kernels)
save('KERNEL_FIDELITY',kernels)
quality=[f"On the frozen OLMoE set, {sums(q,'exact')} of {len(q)} completed requests matched after trimming and case folding. {sums(q,'strict')} matched case exactly. {sums(q,'atLimit')} reached the token ceiling. {sums(q,'contains')} included the expected string as a separate span. Echoes and intermediate values can inflate that last count.",
'The set reuses 100 archival prompts and adds five casing and five multi-step items. Several share templates. The denominators count prompts, not statistically independent reasoning skills. SQL, programming and multi-step outputs received 64 tokens and other tasks 32. The warehouse items test retrieval within a 512-token context. This is not a long-window stress test.',
'The archived Qwen run scored 27/100 at 12 tokens. It has a different stopping budget. No causal model ranking follows. Numerical equivalence, exact formatting, reasoning and system throughput are separate outcomes.']
diagnosis="A separate 160-token diagnostic added a final-answer instruction to one item per category. Four of 12 marked answers matched. Three responses reached the limit. Geese with a trailing period was a formatting miss. The logic answer named Ava instead of Dan. A correct count of two was justified with the wrong values. Longer output alone cannot establish reasoning quality."
quality.extend([diagnosis,"The embedded OLMoE Instruct template matched the AllenAI tokenizer configuration. BOS and EOS are both 50279. The wrapper uses an explicit BOS, role boundaries and a trailing newline. Generation stops at EOG. See olmoe.json, tokenizer-reference.json and diagnostics.csv."])
if q4:quality.append(f"Under the same new tasks and ceilings, Qwen Q4 scored {sums(q4,'exact')}/{len(q4)} with {sums(q4,'atLimit')} at the ceiling. Different tokenizers and chat conventions remain. These observations do not compare BF16 reasoning.")
for k in sorted(set(x['category'] for x in q)):
 z=[x for x in q if x['category']==k]
 quality.append(f"{k} | {sums(z,'exact')}/{len(z)} exact, {sums(z,'atLimit')} at cap.")
save('INTELLIGENCE_EVALUATION',quality)
learn=['Replay uses the first 30 public requests for training and the remaining ordered requests for evaluation. The predictor conditions on layer and the minimum expert ID of the preceding layer. At most one absent expert among the top nine is suggested. The comparison uses layer frequency alone. State is keyed by model checksum and routing layout. No private text is stored in the learned state.']
for flag in ['False','True']:
 z=[x for x in pred if x['frozen']==flag]
 if not z:continue
 u=sums(z,'transitionUseful');o=sums(z,'transitionOffers');v=sums(z,'frequencyUseful');n=sums(z,'frequencyOffers')
 learn.append(('Frozen' if flag=='True' else 'Online')+f" over {len(z)} requests yielded {u:,}/{o:,} useful transition suggestions ({u/o:.2%}), with {o-u:,} misses. Frequency yielded {v:,}/{n:,} ({v/n:.2%}).")
 if flag=='False':learn.append(f"Within each observed router group, deduplication reduced {sums(z,'raw'):,} selections to {sums(z,'grouped'):,} distinct layer experts. Coalescing adjacent IDs would leave {sums(z,'runs'):,} runs per projection. A simulated 125-slot LRU counted {sums(z,'hits'):,} hits. These counts exclude the training period.")
learn.append('Suggestions are scored before updates. The cache is unchanged by forecasts. In replay alone, no speculative I/O took place, so the measured speculative bytes are zero and the counterfactual net SSD effect is unknown. Keep prefetch disabled. For a candidate with hit probability p, value a saved wait at T and a wasted read at W. Schedule only if pT exceeds (1-p)W plus eviction and dispatch costs. An accurate prediction can still have negative value on a warm host.')
live=["The live test used one asynchronous expert slot within a 256 MiB direct pool. At batch 32 the same worker ran five randomized blocks with forecasting disabled, frozen after training or updated online. All 15 streams matched reference prompt IDs, outputs, routes and logits. The staged weights were used only when demanded by the unmodified router.",
"Across five requests, off took 119.609 s and read 37.332 GB from the drive. Frozen took 123.380 s and 38.708 GB. Online took 124.085 s and 38.713 GB. Both predictors used 561 of 929 selections. Online wasted 1.399 GB aligned and used 2.125 GB. Mean online overhead was 0.895 s per prompt (95 percent paired t interval 0.470 to 1.320). Every pair favored off. The exact two-sided p was 0.0625.",
"Sampled process reads were 37.297, 38.698 and 38.720 GB for off, frozen and online. Explicit aligned reads were 37.303, 38.701 and 38.702 GB. Observing a prediction hit does not imply a transfer saved. Keep the predictor disabled. No oversized prefetch inference is claimed."]
save('PREDICTIVE_RESIDENCY',learn+live)
save('LIVE_PREFETCH',live)
end=[x for x in data if x['tag'].startswith('paced-')]
stability=['One worker per stage serves a repeating three-request pattern with fresh contexts at eight-second intervals. The paced interval includes idle time. Active time sums native request timers. No inference about continuous saturation follows.']
for x in end:
 z=[t for t in table('endurance') if t['tag']==x['tag']]
 stability.append(f"{x['requests']} responses in {val(x,'seconds'):.1f} s, {val(x,'activeSec'):.1f} s active. Peak working set {val(x,'peakWSMiB'):.1f} MiB. Private memory changed from {float(z[0]['private'])/2**20:.1f} to {float(z[-1]['private'])/2**20:.1f} MiB. Whole-drive read/write {val(x,'readGB'):.3f}/{val(x,'writeGB'):.3f} GB.")
if not end:stability.append('The earlier Qwen 164-request evidence lasted 1,810.60 seconds under a changing workload.')
for x in end:
 z=[t for t in table('endurance') if t['tag']==x['tag']]
 def median(rows,k):return st.median(float(v[k]) for v in rows)
 stability.append(f"{x['tag']} first versus last 10 median worker seconds {median(z[:10],'active'):.2f} vs {median(z[-10:],'active'):.2f}, median private MiB {median(z[:10],'private')/2**20:.2f} vs {median(z[-10:],'private')/2**20:.2f}. Available physical memory bottomed at {val(x,'minAvailableMiB'):.0f} MiB.")
stability.append("All 113 and 450 token sequences matched their short-run controls. No worker reset occurred within a stage. The first worker rose from about 0.6 to 4.57 GB resident while private memory changed by under 1 MB. A separate below-normal, single-job build occurred during minutes 14 to 17 of the hour and contributed to drive activity. No concurrent inference campaign was running. No longer stage was justified by this repeated two-prompt load.")
save('ENDURANCE',stability)
cache=['Disk 0 counts include OS and concurrent services. Under nonnegative additive attribution the device contribution of a process lies between zero and the entire observed window. Delayed I/O can cross the boundary. A quiet baseline cannot identify the amount of Windows caching during inference.',
'Native views can map the same physical page more than once. Process virtual pages, standby memory, application slots and whole-drive bytes cannot be added. Logical reads omit mapped faults. Hard and soft fault counts were not isolated by process. No cache flush, ETW kernel session or artificial load was used.']
for x in data:
 if x['tag'].startswith('probe-'):
  a=json.loads((base/'raw'/x['receipt']).read_bytes());v=a['events'][0]['result']['end']['residency']
  cache.append(f"{x['tag']} sampled {v['ggufSubset']*v['pageBytes']/2**20:.2f} MiB of resident GGUF virtual pages at request end, a subset of {v['mapped']*v['pageBytes']/2**20:.2f} MiB mapped. This excludes unresolvable names.")
cache.append("The first oversized mapped worker peaked at 2.928 GiB. Available physical memory fell from 19.18 GB to a sampled minimum of 15.81 GB before returning to 19.09 GB. The system cache counter started near 19.25 GB. Reclaimed standby pages can be counted as available. The gross change cannot identify total model residency.")
cache.append("Mapped arithmetic requested 51.754 GB of expert payload with zero application hits, yet the device registered 30.659 GB. A view can be partially touched or backed by a resident page. This gap is not a cache-byte estimate. Direct aligned expert reads were 51.762 and 79.786 GB. Whole-drive deltas exceeded those counts by 1.436 and 0.077 GB respectively. No exact per-process hard-fault or cache attribution is available.")
save('FILE_CACHE_ISOLATION',cache)
stat=['Randomization unit is the prompt block. For L minus A use mean within-block differences and a paired Student interval with four degrees of freedom only when five are complete. Enumerate all sign flips for a two-sided test. With five nonzero differences the smallest attainable two-sided p is 0.0625. Secondary comparisons are exploratory. Shared machine state and carryover limit exchangeability.',
f"Across {len(e)} within-block arm combinations, {sum(x['ids']=='True' for x in e)} agreed on generated IDs and {sum(x['digest']=='True' for x in e)} agreed on full logit digests. These combinations share observations and do not constitute independent tests."]
save('STATISTICAL_ANALYSIS',stat)
limits=['Capacity was demonstrated under two prompts. Performance did not exceed stock on the smaller model. Process-specific SSD attribution and an independent BF16 reference remain open. One machine, repeated templates, shared service activity and nonrandom cache history limit inference. No claim of leak freedom or thermal safety beyond observed counters. SSD and CPU temperature histories are unavailable.']
save('LIMITATIONS',limits+cache)
save('SCIENTIFIC_CONTRIBUTION',['A reproducible Windows boundary study separates model payload, process memory and device counters. The interrupted comparison exposes why a guard refusal and a warm-cache observation cannot establish a speedup. The route replay is exploratory. Prior art covers activation tracing, learned replacement and SSD execution.']+limits)
save('PUBLICATION_READINESS',['Research draft only. Replicate the corrected kernel control, independently verify oversized output, repeat on a stable server, audit answer grading and review the target venue disclosure requirements. The sole author should review the extent of tool-assisted implementation, analysis and drafting before submission.']+limits)

refs=['Alizadeh et al. LLM in a flash. arXiv 2312.11514.','Xue et al. MoE-Infinity. arXiv 2401.14361.','Kim et al. FlashMoE. arXiv 2601.17063.','Suram. Capacity-Law Serving of a 235B Mixture-of-Experts Model. arXiv 2612.15529.','Liang et al. SSD-LLaMA. arXiv 2609.18110.','ggml-org. llama.cpp b12774. Commit 171527522610996f5f0acf12334e185156ca8f44.','Unsloth. Qwen3-30B-A3B-GGUF. Hugging Face revision d5b1d57bd0b504ac62ae6c725904e96ef228dc74.','Gad M. Project ATLAS adaptive residency. NexusLLM research archive, 2027.']
disclosure=meta['ai_assistance_disclosure']
intro='Can a 32 GiB desktop preserve model output when the weights exceed physical memory? I studied this question on a Dell OptiPlex 3000 with an Intel Core i5-12500, a Samsung 860 QVO SSD and Windows 11 Pro. The measurements separate the weight payload, application pool, resident pages and physical device activity.'
history='Earlier Qwen Q4 trials on this server took 709.30 seconds with fresh direct reads and 90.54 seconds with persistent mapped access. Whole-drive reads were 243.605 and 2.099 GB. All 12 generated sequences matched. That comparison changed process lifetime and access mode together [8].'
method='I used CPU inference with four threads, greedy decoding, one sequence, 512 context tokens and matched batch and microbatch widths. The OLMoE comparison froze five prompts in randomized treatment order within each block. Each arm used the same Q4 K M file and a 12-token ceiling. A separate evaluation used batch 64 and longer generation. The server retained normal services and its existing pagefile.'
finding='The corrected comparison favored stock mapping on OLMoE. Prefetch increased device reads and latency. A separate service became active during the first block. Available memory fell below stock admission. I preserved the interrupted block and excluded refusals from performance denominators.'
visual=Image.new('RGB',(1500,520),'white');draw=ImageDraw.Draw(visual)
font=lambda size:ImageFont.truetype('C:/Windows/Fonts/arial.ttf',size)
draw.text((20,12),'First prompt under changing server load',font=font(42),fill='#132b40')
for j,(label,k,scale) in enumerate([('Wall seconds','seconds',45),('Whole drive GB read','readGB',10)]):
 x=20+760*j;draw.text((x,104),label,font=font(32),fill='#13726a')
 for i,(a,name) in enumerate(zip(first,['Stock B','Hybrid H','Direct M'])):
  y=180+i*92;v=val(a,k)
  draw.text((x,y),name,font=font(30),fill='#24364b')
  draw.rectangle((x+170,y,x+170+int(355*v/scale),y+34),fill=['#536e86','#007c76','#b46a30'][i])
  draw.text((x+540,y),f'{v:.4f}',font=font(29),fill='#24364b')
draw.text((20,463),'One observation per arm. Device reads include background traffic. All three answers failed exact grading.',font=font(27),fill='#465e70')
visual.save('comparison.png')
img=Image.new('RGB',(1500,340),'white');d=ImageDraw.Draw(img)
for j,(h,l) in enumerate([('SSD files','Shared and expert weights'),('Windows memory','Cached pages and mappings'),('CPU worker','Shared weights and slots')]):
 x=5+j*505;d.rounded_rectangle((x,32,x+462,252),18,fill=['#e8eff4','#dfefed','#f7eddf'][j]);d.text((x+19,78),h,font=font(38),fill='#102d44');d.text((x+19,155),l,font=font(28),fill='#163d53')
 if j<2:d.text((x+466,112),'>',font=font(45),fill='#30726b')
d.text((10,283),'Explicit expert reads use unbuffered handles. The mapped path can reuse cached pages.',font=font(30),fill='#354e64')
img.save('hierarchy.png')
pages=[
[(title,[author,org,intro]),('Main finding',[milestone,finding]),('Study design',[method,'@hierarchy.png'])],
[('What fits in memory',capacity[:3]),('Admission and safety',[capacity[4],capacity[5]]),('Prior work',['Flash-aware scheduling [1], trace-based prefetching [2] and learned SSD cache policies [3] precede this study. CPU-only direct reads above RAM capacity [4] and hybrid three-tier inference [5] also have precedent. I make no priority claim.'])],
[('Oversized model results',['The arithmetic prompt asked for the digit equal to two plus two. The second prompt asked who was youngest given that Kim is older than Sam and Ali is older than Kim. Labels 0 and 1 identify these prompts. L denotes mapped access. M denotes paced explicit reads.',*capacity[6:]]),('Windows cache and working set',[cache[-2],cache[-1],history])],
[('Matched OLMoE comparison',[arms[0],'@comparison.png',*arms[5:8]]),('Statistical boundary',[stat[0]])],
[('Kernel control',kernels),('Live predictive reads',live)],
[('Answer quality',quality[:3]+[diagnosis]+[x for x in quality if x.startswith('Under the same')]),('Prediction under replay',learn)],
[('Prompt grouping',wide),('Endurance on OLMoE',stability)],
[('Evidence boundaries',[cache[0],cache[1],arms[-1]]),('Conclusion',limits),('AI Assistance Disclosure',[disclosure]),('References',[f'[{i}] {s}' for i,s in enumerate(refs,1)])]]
md=[];tex=[r'\documentclass[11pt]{article}',r'\usepackage[margin=1in]{geometry}',r'\usepackage{graphicx}',r'\begin{document}']
doc=docx.Document();doc.core_properties.author=author;doc.core_properties.title=title
sect=doc.sections[0];sect.top_margin=sect.bottom_margin=Inches(.8);sect.left_margin=sect.right_margin=Inches(.88)
sect.header.paragraphs[0].text='PROJECT ATLAS     /     SYSTEMS RESEARCH                                          SERVER-OAH'
sect.footer.paragraphs[0].text='Old Alex Hub, LLC     /     Research draft     /     2027'
for style,size,color in [('Normal',10.5,'1B3041'),('Heading 1',16,'126A65'),('Title',24,'000000'),('Header',8,'4A6672'),('Footer',8,'4A6672')]:
 stl=doc.styles[style];stl.font.name='Calibri';stl.font.size=Pt(size);stl.font.color.rgb=RGBColor.from_string(color);stl.paragraph_format.space_after=Pt(6);stl.paragraph_format.line_spacing=1.09
pdf=Canvas('ATLAS.pdf',pagesize=(612,792));pdf.setAuthor(author);pdf.setTitle(title)
for j,page in enumerate(pages,1):
 if j>1:doc.add_page_break()
 pdf.setFont('Helvetica-Bold',9);pdf.setFillColorRGB(.1,.32,.4);pdf.drawString(48,752,'PROJECT ATLAS     /     SYSTEMS RESEARCH');pdf.drawRightString(564,752,'SERVER-OAH     /     2027')
 pdf.setStrokeColorRGB(.7,.8,.82);pdf.line(48,741,564,741)
 y=720
 for head,paras in page:
  main=head==title
  doc.add_heading(head,0 if main else 1)
  md.append(('# ' if main else '## ')+head)
  tex.append(r'\section*{'+head+'}')
  for i,line in enumerate([head]+paras):
   if i:
    if line.startswith('@'):
     path=line[1:];doc.add_picture(path,width=Inches(6.5));md.append('!['+head+']('+path+')');tex.append(r'\includegraphics[width=\linewidth]{'+path+'}')
     height=500*Image.open(path).height/1500;y-=height;pdf.drawImage(path,48,y,500,height);y-=12;continue
    md.append(line);tex.append(line.replace('%',r'\%').replace('_',r'\_')+'\n')
    p=doc.add_paragraph(line)
    if head=='References':p.runs[0].font.size=Pt(9);p.paragraph_format.space_after=Pt(3)
   f='Helvetica-Bold' if not i or line==author else 'Helvetica'
   size=(23 if main else 16) if not i else (9 if head=='References' else 10.7)
   pdf.setFont(f,size);pdf.setFillColorRGB(*((.05,.4,.39) if not i and not main else (.08,.16,.24)))
   for part in simpleSplit(line,f,size,515):
    y-=size;pdf.drawString(48,y,part);y-=size*.31
   y-=5 if head=='References' else 9
  y-=4
 print(j,round(y));assert y>42
 pdf.setFont('Helvetica',9);pdf.drawString(48,30,'Old Alex Hub, LLC     /     Research draft');pdf.drawRightString(564,30,f'{j}     /     {len(pages)}');pdf.showPage()
pdf.save();doc.save('ATLAS.docx')
Path('ATLAS.md').write_text('\n\n'.join(md),'utf8');Path('ATLAS.tex').write_text('\n'.join(tex+[r'\end{document}']),'utf8')
reader=PdfReader('ATLAS.pdf');body=' '.join(' '.join(p.extract_text() for p in reader.pages).split())
assert reader.metadata.author==author and author in body and disclosure+' References' in body
assert docx.Document('ATLAS.docx').core_properties.author==author



