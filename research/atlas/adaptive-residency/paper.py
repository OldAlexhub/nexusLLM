import platform
if platform.node().upper()!='SERVER-OAH':raise SystemExit('wrong host')
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import simpleSplit
import csv
root=Path(__file__).parent
for n,f in [('Body','georgia'),('Bold','georgiab'),('Sans','segoeui'),('Head','segoeuib')]:
    pdfmetrics.registerFont(TTFont(n,'C:/Windows/Fonts/'+f+'.ttf'))
c=Canvas(str(root/'ATLAS-paper.pdf'),pagesize=(612,792))
c.setTitle('Expert residency and file-cache effects in CPU mixture-of-experts inference')
c.setAuthor('Mohamed Gad, MSDS')
c.setSubject('Sole author and principal investigator / Old Alex Hub, LLC / Orlando, Florida, USA')
ink='#112D41';teal='#00756F';muted='#466174';accent='#BB512F';light='#E8F2F1'
def txt(x,y,t,font='Sans',size=10,color=ink):
    c.setFillColor(HexColor(color));c.setFont(font,size);c.drawString(x,y,t)
def line(y):
    c.setStrokeColor(HexColor('#B5C8CD'));c.line(48,y,564,y)
def page(i,name):
    global y
    if i>1:
        print(i-1,round(y));assert y>=40;c.showPage()
    txt(48,752,'NEXUSLLM     /     PROJECT ATLAS', 'Head',9,teal)
    txt(405,752,'SYSTEMS RESEARCH     •     DRAFT', 'Head',9,muted)
    line(741);line(44)
    txt(48,27,'SERVER-OAH    /    CPU INFERENCE     •     JANUARY 2027','Head',8,muted)
    txt(529,27,f'{i:02d} / 06','Head',9,teal)
    y=708
    for l in name.split('|'):txt(48,y,l,'Bold',22);y-=28
    y-=3
def head(t):
    global y
    txt(48,y,t,'Head',13,teal);y-=19
def para(t):
    global y
    size=10.55 if c.getPageNumber()==1 else 10.85
    for l in simpleSplit(t,'Body',size,514):
        txt(48,y,l,'Body',size);y-=14.5 if c.getPageNumber()==1 else 16
    y-=10
def note(t):
    global y
    for l in simpleSplit(t,'Sans',9.4,510):
        txt(48,y,l,'Sans',9.4,muted);y-=13
    y-=10
def table(xs,rows):
    global y
    for i,row in enumerate(rows):
        if not i or i%2==0:
            c.setFillColor(HexColor(ink if not i else light));c.rect(48,y-6,516,21,stroke=0,fill=1)
        for j,t in enumerate(row):
            assert pdfmetrics.stringWidth(t,'Head',9.5)<(xs+[564])[j+1]-xs[j],t
            txt(xs[j],y,t,'Head' if i==0 or not j else 'Sans',9.5,'#FFFFFF' if not i else ink)
        y-=21
    y-=5
def bars(rows,unit):
    global y
    mx=max(v for _,v in rows)
    for label,v in rows:
        txt(48,y,label,'Head',9.5)
        c.setFillColor(HexColor(teal if v<.5*mx else '#426985'));c.rect(182,y-2,max(.8,290*v/mx),10,fill=1,stroke=0)
        txt(482,y,f'{v:.2f} {unit}','Head',9.5)
        y-=19
    y-=6
page(1,'Expert residency and file-cache effects|in CPU mixture-of-experts inference')
txt(48,y,'Sole author and principal investigator  /  Mohamed Gad, MSDS','Head',11,teal);y-=16
txt(48,y,'Old Alex Hub, LLC  /  Orlando, Florida, USA','Sans',10,muted);y-=24
head('Abstract')
para('I evaluated Qwen3-30B-A3B Q4_K_M on a shared six-core Windows server with a SATA SSD. Fresh direct-read workers with frequency decay transferred 243.13 GB of expert weights in 709.30 seconds for 12 questions. A persistent worker using mapped expert views finished in 90.54 seconds. Its token and logit streams matched all 12 controls. Drive counters changed from 243.60 to 2.10 GB across those windows. Those totals include other activity and the mapped path benefited from the Windows file cache.')
para('At fixed batch size and memory, adaptive retention increased cache hits in five paired comparisons. Its latency and device-read intervals included zero. A separate 100-question evaluation produced identical outputs for both compared configurations, with only 27 exact matches. A 30-minute test showed substantial sensitivity to host memory availability. These results support conditional reuse of mapped pages and caution against interpreting expert-hit rates as physical storage savings.')
head('1   Introduction')
para('A sparse model activates a fraction of its experts for a given token. Different tokens can touch many of the same experts, but the time between those activations depends on how prompt tokens are scheduled. At eight tokens per batch, even a short prompt can traverse every layer several times. A small resident pool may therefore face a near-complete turnover before reuse.')
head('2   Research hypothesis')
para('The experiment asks whether software retention can reduce physical storage traffic at a fixed memory budget while preserving greedy inference. I distinguish three mechanisms. Larger prompt batches expose common expert requests together. A long-lived worker retains selected experts. Mapped views can reuse pages that the operating system still holds after a view closes. Only the first two mechanisms are directly visible in the application’s expert counters.')
head('Principal result')
para('The mapped path changed the storage behavior most. In comparable 256 MiB persistent runs, direct access missed on 239.17 GB of expert payload and mapped access missed on 239.69 GB. The close agreement in demand, accompanied by very different device counts, points to a material role for the OS cache. The study does not establish an advantage over stock llama.cpp.')
note('Research draft • No production change. GB means 10⁹ bytes. MiB and GiB use powers of two. All new runs were local to SERVER-OAH. The historical workstation data are used only for trace verification.')
page(2,'Mechanism and experimental design')
head('3   Architecture and mathematical formulation')
para('The CPU plugin reads the selected router IDs and binds the three projection slices for each distinct expert in a layer. It protects all hits before choosing victims. The existing matrix kernel applies the routed weights to the corresponding token rows. The layer releases its leases only after checking that the backend used the bindings. In the direct path, up to three unbuffered reads may overlap computation. The mapped path exposes views of the original file.')
para('Let N be the number of reuses before eviction and H the event N > 0. For retrieval cost c and resident bytes b, an expected saving density is')
txt(83,y,'V = Pr(H) × E[N | H] × c / b.','Bold',13,teal);y-=26
para('An unconditional estimate of N already includes zeros. Multiplying that estimate by Pr(H) again would discount low-frequency experts twice. For equal slots, ranking by avoided cost is equivalent to ranking by density. Since future reuse is unobserved, I tested proxies. Adaptive decay updates each traversal score as s ← αs + I, where I indicates membership in the layer’s routed set. The coefficient α = 0.65 + 0.30h uses the prior smoothed layer hit fraction h. The hybrid also weighs reuse intervals, co-activation and measured view setup and release time. These are proxies for mapping overhead, not physical fault service times.')
head('4   Worker and compatibility checks')
para('Each request creates a new context and greedy sampler. Only expert bindings and policy history survive by default. Optional prefix reuse serializes the first complete batch of a longer prompt. It requires identical token IDs in the same worker, with fixed model, template, positions, sequence zero and context. A fresh context imports the state. The suffix and answer are computed normally. A separate fingerprint keys aggregate policy statistics across restarts.')
head('5   Methods')
para('The OptiPlex 3000 provided 34,033,348,608 usable physical bytes, an i5-12500 and a 1 TB Samsung 860 QVO. The file contained 18.551 GB of tensors including 17.553 GB of routed weights. I used llama.cpp b12774, Clang 23.1.8, four CPU threads, a 512-token context and at most 12 generated tokens. I shuffled the archived questions with seed 4129 and alternated the order of fresh-process controls. I required 6 GiB free memory and at most 89% committed memory. I did not flush OS caches.')
note('The original admission rule rejected the stock mmap arm at 18.66 GB available against 26.50 GB required. The 8 GiB pool also failed the commit test. All cache sizes refer to the application pool only.')
page(3,'From the archived trace to server results')
head('6   Historical reconstruction')
para('I independently regraded 12 archived responses and replayed every layer selection from MOHAMEDGAD. Its 87-slot pool faced at least 376 intervening distinct expert keys before prompt reuse. Replaying the exact decay and tie-breaking policy reproduced 0 hits in 71,984 prompt requests and 628 hits in 11,520 generation requests. Of 237.294 GB tracked, 206.132 GB occurred in prompt processing. Counting each expert once per question and layer gives 108.365 GB of prompt payload on those routes. This is a trace calculation, not an executable latency bound.')
head('7   Server baseline and component results')
table([55,201,274,346,423,492],[['Configuration','Time (s)','Drive GB','Miss GB','Hits','Correct'],['B   Direct LRU','723.24','245.885','245.612','0','8 / 12'],['C   Direct decay','709.30','243.605','243.127','888','8 / 12'],['D   Persistent decay','697.07','240.408','239.168','2,297','8 / 12'],['Mapped decay','90.54','2.099','239.689','2,112','8 / 12']])
note('Table 1. Batch 8, 256 MiB. Miss GB counts payload absent from application slots. Drive GB is the whole-device delta. All four arms produced the same 47 tokens and identical token-and-logit files.')
head('Figure 1   Elapsed time for the 12-question panel')
bars([('Direct LRU',723.24),('Direct decay',709.30),('Persistent decay',697.07),('Mapped decay',90.54)],'s')
para('Persistence alone cut aligned bytes by 1.63% against C. Mapping reduced observed end-to-end time by 87.2% against C. Correct answers per minute rose from 0.677 to 5.302. Peak working set rose from 1,159 to 2,276 MiB. This omits Windows standby pages, which can serve subsequent faults. Repeated misses accounted for 54.0% of payload in C within individual workers and 93.5% in D over the longer process lifetime.')
para('On one 23-token prompt, raising the direct microbatch from 8 to 64 reduced requests from 4,726 to 3,199. The isolated direct runs also differed in pool size, but neither had hits. On the full panel at 64, three answers changed from C. I therefore keep the faster batch configuration separate from the exact results.')
page(4,'Paired comparisons and transfer')
head('8   Statistical analysis')
para('Five paired full panels per batch size compared adaptive and fixed decay with a 512 MiB mapped pool. Order alternated. Policy history carried forward. Intervals are percentile bootstrap intervals for the mean paired difference using 5,000 resamples of pairs. They describe these runs. The small sample and shared cache state limit generalization.')
table([55,204,292,402],[['Adaptive minus fixed','Mean','Median','95% interval'],['Batch 8 time (s)','−2.906','−0.004','−9.814 to +1.379'],['Batch 8 drive (GB)','−0.100','+0.013','−1.250 to +0.770'],['Batch 8 hits','+1,193','+1,195','+1,189 to +1,195'],['Batch 64 time (s)','−0.260','−0.101','−0.473 to −0.064'],['Batch 64 drive (GB)','−0.0003','+0.0039','−0.0136 to +0.0105']])
para('At batch 8, adaptive decay avoided 3.32 GB more application misses on average. All ten panels matched C exactly. With persisted statistics, hits rose from 6,155 to 6,165 and then stayed flat. Fixed decay had 4,970 hits each time. At 64, both policies scored 9/12 and matched one another exactly. The warm adaptive run gained 195 hits between the first and fifth panels. Neither series demonstrates a durable physical-read improvement from learning.')
head('9   Frozen evaluation')
para('The 100 synthetic questions span ten categories. Each configuration processed 5,944 prompt and 845 generated tokens. Both passed 27 items and produced identical token and logit streams. They passed ten document, ten English and seven logic items. None of the other categories passed. Fifty adaptive responses reached the token ceiling. The low scores constrain any claim about the utility of the system.')
para('Adaptive decay with prefix reuse took 595.67 seconds versus 623.05 for fixed decay. The nine successful restores skipped 576 prefix tokens. Whole-drive reads were 0.886 versus 0.847 GB. Policy and prefix reuse changed together, so the timing difference cannot be assigned to either component alone. In a separate two-request prefix test, both streams matched and expert requests fell from 20,128 to 17,142.')
head('10   Bounded direct access')
para('For two requests, a 4 GiB pool reduced unbuffered reads from 31.373 to 21.743 GB versus 512 MiB. Elapsed time fell from 89.36 to 64.22 seconds, while peak working set increased from 1,414 to 4,999 MiB. Both pairs matched C. This is one comparison with bounded expert storage, not evidence for models exceeding installed RAM.')
page(5,'Endurance, limitations and implications')
head('11   Sustained service')
para('One adaptive worker completed 164 requests in 1,810.60 seconds at batch 8. All 164 token and logit files matched the corresponding reference. Peak private memory was 250.21 MiB. Peak working set was 2,499 MiB. A single shrink event occurred. No safety abort was required.')
bars([(str(i*5)+'–'+str(i*5+5)+' min   /   '+r['requests']+' replies',float(r['driveGB'])) for i,r in enumerate(list(csv.DictReader((root/'endurance.csv').open()))[:6])],'GB')
note('Figure 2. Whole-drive reads in six complete five-minute windows. Two more replies completed in the final 10.6 seconds. Minimum available memory rose from about 8 GiB to nearly 16 GiB in the last two full windows.')
head('12   Discussion and limitations')
para('A concurrent server workload changed the memory available to Windows. Device reads fell as memory recovered, even with the same model and policy. The observation is consistent with file-cache reuse, but neither process-attributed physical reads nor exact cache-hit counts were available. A repeated workload, operating-system scheduling and other disk users also confound this comparison. No speedup over standard llama.cpp can be inferred. The host had enough installed memory to contain this model.')
page(6,'Related work and conclusions')
head('13   Related work and future research')
para('MoE-Infinity [1] studies trace-informed caching. FlashMoE [2] already combines recency and frequency for SSD-backed inference. SSD-LLaMA [3] investigates tiered delivery with complete expert execution. Kyung et al. [4] highlight energy costs that bytes alone cannot quantify. A future test should isolate file-cache residency, pair the stock runtime under equal headroom and replicate across independent restarts and larger models.')
head('14   Conclusion')
para('Mapping delivered the largest observed gain. Adaptive retention reduced application misses, but physical savings remain unresolved. These data support a research prototype, not a production rollout or a novelty claim.')
head('AI Assistance Disclosure')
para('The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.')
head('References')
for i,ref in enumerate(['Xue et al.   MoE-Infinity   •   2401.14361','Kim et al.   FlashMoE   •   2601.17063','Liang et al.   SSD-LLaMA   •   2609.18110','Kyung et al.   SSD energy study   •   2508.06978']):
    x=48+258*(i%2);v=y-14*(i//2)
    txt(x,v,f'[{i+1}] '+ref,'Sans',8.7,teal);c.linkURL('https://arxiv.org/abs/'+ref.split()[-1],(x,v-3,x+232,v+10))
print(6,y-14);assert y-14>=47
c.save()
