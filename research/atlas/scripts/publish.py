"""Single source for LaTeX, editable Word, vector figures, review slides and tables."""
from pathlib import Path
import csv,json,re,statistics as st,subprocess,sys,os,tempfile,shutil
os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
a=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(a/'analysis'))
from reduce import read,reduce,write
from figures import main as draw,rows
from dashboard import dashboard
from docx import Document
from docx.shared import Pt,Inches,RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.enum.text import WD_ALIGN_PARAGRAPH as align
host='MOHAMEDGAD';t=a/'tables'/host;raw=a/'results'/host;m=a/'manuscript'
def py(p):subprocess.run([sys.executable,'-B',a/'analysis'/p],check=True)
py('checks.py')
s=reduce(host);dashboard();draw()
if shutil.which('Rscript'):subprocess.run(['Rscript',a/'analysis/paired.R',host],check=True)
trials=rows(t/'trials.csv')
def med(data,key):return st.median(float(x[key]) for x in data)
def subset(group,**opts):return [x for x in trials if x['group']==group and all(x[k]==str(v) for k,v in opts.items())]
def tex(x):
    return ''.join({'%':r'\%','&':r'\&','#':r'\#','$':r'\$','_':r'\_','{':r'\{','}':r'\}','~':r'\textasciitilde{}','>':r'$>$','<':r'$<$','–':'--','’':"'",'“':'\x60\x60','”':"''",'×':r'$\times$','≥':r'$\geq$','≤':r'$\leq$','−':'$-$'}.get(c,c) for c in str(x))
def compile_pdf(folder,file):
    with tempfile.TemporaryDirectory() as tmp:
        for _ in range(2):
            run=subprocess.run(['pdflatex','-no-shell-escape','-interaction=nonstopmode','-halt-on-error','-output-directory='+tmp,file+'.tex'],cwd=folder,capture_output=True)
            log=run.stdout.decode(errors='replace')
            if run.returncode:raise RuntimeError(log[-1400:])
        print(file, [line for line in log.splitlines() if 'Overfull' in line or 'Output written' in line][:12])
        shutil.copyfile(Path(tmp)/(file+'.pdf'),folder/(file+'.pdf'))
doc=Document();sec=doc.sections[0];sec.page_width=Inches(8.5);sec.page_height=Inches(11)
sec.left_margin=sec.right_margin=Inches(.93);sec.top_margin=Inches(.87);sec.bottom_margin=Inches(.82)
sec.header_distance=sec.footer_distance=Inches(.44)
ink='153148';sea='006F65';muted='485E6C'
def style(run,size=11,color=ink,b=False,font='Cambria'):
    run.font.name=font;run.font.size=Pt(size);run.font.color.rgb=RGBColor.from_string(color);run.bold=b
def small(par,text):
    style(par.add_run(text),9,muted,True,'Calibri')
small(sec.header.paragraphs[0],'NEXUSLLM    /    PROJECT ATLAS                                             SYSTEMS RESEARCH     •     01 JAN 2027')
foot=sec.footer.paragraphs[0];foot.alignment=align.RIGHT;small(foot,'MOHAMED GAD     /     OLD ALEX HUB, LLC                                    REVIEW DRAFT     /     ')
x=OxmlElement('w:fldSimple');x.set(qn('w:instr'),'PAGE');foot._p.append(x)
doc.core_properties.author='Mohamed Gad, MSDS';doc.core_properties.last_modified_by='Mohamed Gad, MSDS';doc.core_properties.subject='Sole author and principal investigator / Old Alex Hub, LLC / Orlando, Florida, USA'
doc.styles['Normal'].font.name='Cambria';doc.styles['Normal'].font.size=Pt(11.5)
pf=doc.styles['Normal'].paragraph_format;pf.space_after=Pt(6);pf.line_spacing=1.04
out=[r"""\documentclass[11pt,letterpaper]{article}
\usepackage[margin=.95in,top=.91in,bottom=.88in,headheight=15pt]{geometry}
\usepackage[T1]{fontenc}
\usepackage{lmodern,graphicx,xcolor,booktabs,hyperref}
\definecolor{ink}{HTML}{153148}\definecolor{sea}{HTML}{006F65}\definecolor{muted}{HTML}{485E6C}
\hypersetup{colorlinks=true,urlcolor=sea,linkcolor=sea,pdfauthor={Mohamed Gad, MSDS},pdftitle={When recency fails in SSD-backed mixture-of-experts inference},pdfsubject={Sole author and principal investigator / Old Alex Hub, LLC / Orlando, Florida, USA}}
\setlength{\parindent}{0pt}\setlength{\parskip}{6.2pt}
\makeatletter
\def\@oddhead{\sffamily\footnotesize\color{muted}NEXUSLLM\quad / \quad PROJECT ATLAS\hfill SYSTEMS RESEARCH\quad / \quad 01 JAN 2027}
\def\@oddfoot{\sffamily\footnotesize\color{muted}MOHAMED GAD \quad / \quad OLD ALEX HUB, LLC\hfill REVIEW DRAFT\quad / \quad \thepage}
\makeatother
\raggedbottom\emergencystretch=2em
\begin{document}\color{ink}"""]
def block(text,kind='p'):
    if kind=='page':out.append(r'\clearpage');return
    level=dict(title=0,h=1,sub=2).get(kind)
    p=doc.add_paragraph(style=('Title' if level==0 else 'Heading '+str(level)) if level!=None else 'Normal')
    f=p.paragraph_format;f.space_before=Pt(5 if kind=='sub' else 0)
    sizes={'title':24,'h':19,'sub':13,'caption':9.6,'author':12,'ref':10.5,'p':11}
    colors=dict(sub=sea,caption=muted,author=sea)
    style(p.add_run(text),sizes[kind],colors.get(kind,ink),level!=None or kind=='author','Calibri' if level!=None or kind in ('caption','author') else 'Cambria')
    if kind=='h':f.page_break_before=True
    if kind=='caption':f.space_before=Pt(3)
    if level!=None:f.space_after=Pt(6)
    fmt={'title':r'\fontsize{23}{27}\selectfont\sffamily\bfseries\raggedright','h':r'\LARGE\sffamily\bfseries\raggedright','sub':r'\large\sffamily\bfseries\color{sea}','caption':r'\small\sffamily\color{muted}\raggedright','author':r'\sffamily\bfseries\color{sea}','ref':r'\small','p':''}
    out.append('{'+fmt[kind]+' '+tex(text)+r'\par}')
def h(s):block('','page');block(s,'h')
def p(s):block(s)
def sub(s):block(s,'sub')
def caption(s):block(s,'caption')
tableid=0
def table(labels,body,note):
    global tableid
    tableid+=1
    data=[labels]+body
    with (a/'tables'/('paper-%02d.csv'%tableid)).open('w',newline='',encoding='utf8') as f:csv.writer(f).writerows(data)
    caption('Table '+str(tableid)+'. '+note)
    tab=doc.add_table(rows=0,cols=len(labels));tab.autofit=False
    lengths=[max(len(str(row[j])) for row in data)+3 for j in range(len(labels))]
    for j,c in enumerate(tab.columns):c.width=Inches(6.6*lengths[j]/sum(lengths))
    out.append(r'{\small\sffamily\renewcommand{\arraystretch}{1.19}\begin{tabular*}{\linewidth}{@{\extracolsep{\fill}}l'+'r'*(len(labels)-1)+r'@{}}\toprule')
    for i,row in enumerate(data):
        cells=tab.add_row().cells
        for j,(v,cell) in enumerate(zip(row,cells)):
            par=cell.paragraphs[0];par.paragraph_format.space_after=Pt(2);par.paragraph_format.space_before=Pt(2)
            if j:par.alignment=align.RIGHT
            style(par.add_run(str(v)),10,ink if i else 'FFFFFF',not i,'Calibri')
            shade=OxmlElement('w:shd');shade.set(qn('w:fill'),ink if not i else ('EDF4F5' if i%2 else 'F9FAFA'));cell._tc.get_or_add_tcPr().append(shade)
        out.append(' & '.join(tex(v) for v in row)+r'\\'+(r'\midrule' if i==0 else ''))
    out.append(r'\bottomrule\end{tabular*}\par}')
def fig(name,cap):
    doc.add_picture(str(a/'figures'/(name+'.png')),width=Inches(6.47))
    doc.paragraphs[-1].paragraph_format.space_after=Pt(0)
    out.append(r'\includegraphics[width=.99\linewidth]{../figures/'+name+r'.pdf}\par')
    caption(cap)
hist=a.parents[1]/'benchmarks/results/nvnm-phase15'/host
cache=rows(a/'tables/cache.csv')
inv=read(raw/'models.json');pr=read(raw/'precision.json')
names={'sparse':'OLMoE','dense':'Qwen2.5 0.5B','q4':'Qwen3 4B','qmoe':'Qwen3 30B'}
def matched(task,policy):return next(z for z in cache if z['task']==task and z['policy']==policy and z['slots']=='65')
def V(task,k,field='median'):return s['pairs'][task][k][field]

title='When recency fails in SSD-backed mixture-of-experts inference'
author='Sole author and principal investigator  /  Mohamed Gad, MSDS'
doc.core_properties.title=title
block(title,'title');block(author,'author');caption('Old Alex Hub, LLC  /  Orlando, Florida, USA')
caption('Project ATLAS   •   Windows CPU inference, expert retention and persistent prefix reuse')
sub('Abstract')
abstract=f"""A mixture-of-experts model may revisit the same experts on consecutive tokens and still miss every lookup in a small global cache. I study this failure on a 32 GiB Windows workstation. In an OLMoE trace, 120 distinct intervening experts separate successive visits to a layer, exceeding a 65-slot cache. Global least recently used replacement recorded zero hits on 16,384 decode lookups. I implemented a decaying frequency counter in a direct-read CPU backend and compared three execution paths in five shuffled blocks per prompt. Against direct recency replacement, the new policy reduced aligned decode bytes by {V('hello','logicalPct'):.1f}% and {V('confirm','logicalPct'):.1f}% and increased mean paired throughput by {V('hello','pct','mean'):.1f}% and {V('confirm','pct','mean'):.1f}%. Mapped views had the highest median rates under uncontrolled operating-system caching. A second architecture, Qwen3-30B-A3B, produced matching two-token outputs and logit streams through both paths with a 256 MiB expert budget. Separately, restoring identical Qwen2.5 prefixes cut median prompt CPU time by 76–98% in the initial three configurations. These results support selective reads and exact reuse on this machine. In a sequential extension, Qwen3 solved eight of twelve tasks within 120 cumulative worker seconds versus four for the smaller dense control. No tested payload exceeded installed RAM."""
p(abstract);(a/'supplementary/ABSTRACT.md').write_text('# '+title+"\n\n**Sole author and principal investigator**  \nMohamed Gad, MSDS  \nOld Alex Hub, LLC  \nOrlando, Florida, USA\n\n"+abstract+"\n\n## AI Assistance Disclosure\n\nThe author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.\n",encoding='utf8')
sub('1   Introduction')
p('A desktop inference engine must decide what stays in memory when a token needs only a fraction of the weights. The natural unit in a routed feed-forward layer is an expert. The routing network identifies a small set, the executor applies their matrices and the model moves to the next layer. This order creates a problem for a global cache. An expert can be popular within its own layer and old relative to every intervening layer.')
p('The first research question is whether replacement alone can reduce demand at fixed capacity, while preserving every sampled logit. The second asks whether the same loading mechanism can run a different sparse architecture. A third asks whether saving the results of past computation changes the cost of an identical prompt. I also measure how many constrained tasks the resulting systems complete correctly in the same time.')
p('The unit of evidence matters. Logical bytes describe an algorithm, device counters describe a shared computer, and exact answers describe a task under a scoring rule. This study measures each separately. A smaller allocation for expert weights by itself answers none of the questions about system memory or useful capability.')
caption('Keywords   •   sparse inference, Windows, direct I/O, expert caching, KV state, local language models')
h('2   Prior systems and research questions')
sub('2.1   Storage, sparsity and placement')
p('LLM in a flash exploits locality and groups small weight reads [1]. FlashMoE and MoE-Infinity study expert retention and activation history [2, 3]. Fiddler and KTransformers divide inference work between processors [4, 19]. PowerInfer uses activation locality [6], while FlexGen treats the storage hierarchy as part of a throughput scheduling problem [9]. Their hardware, batch sizes and objectives differ from a single CPU request. ATLAS therefore compares implementations on the same machine and uses these papers to motivate the controls.')
p('ProMoE and work on trained routing prediction [5, 16] raise a specific question. Does an early guess move enough useful data to justify the extra traffic? Here a poor prediction can consume the same bandwidth needed for a mandatory read. I evaluate that tradeoff before issuing speculative requests.')
sub('2.2   State and precision')
p('LMCache, Tutti, InfiniGen and SGLang approach reuse, storage or selection of attention state from different directions [11–13, 17]. My narrower experiment serializes the state of one sequence at a fixed boundary. It measures how much CPU work a repeat request avoids while restoring every prior position.')
p('Any-Precision LLM, PagedMoE and APRO-MoE explore precision as another way to manage movement [7, 8, 10]. They motivate a separate test of whether the discarded information in a quantized block can be recovered exactly. I measure the residual bytes and reconstruction error explicitly. The probe makes no prediction about language quality.')
sub('2.3   Decisions fixed before live comparisons')
p('H1 required a 10% reduction in aligned decode traffic and exact output for each prompt. H2 screened speculation at precision ≥50% and wasted bytes ≤5% of demand. H3 required lower preparation CPU time and recovery of serialization cost within five repeat uses. H4 required execution on a second architecture. A separate capacity claim required real unique weights above installed RAM.')
p('H5 required at least one additional correct task within 120 cumulative worker seconds. H6 tested reversible refinement. H7 compared issuing the same read plan in the scheduler and in a separate thread. The study distinguishes a failure of a tested rule from evidence against all possible implementations.')
p('The archived routes were available during development. The supplier question checks transfer to a different prompt under a frozen rule. It is neither a blind holdout nor a random sample of user traffic. The narrow contribution is a measured explanation for loss of locality and a reproducible way to test its repair on a Windows CPU.')
h('3   Architecture and performance model')
sub('3.1   From a tensor file to an active expert')
p('The loader reads version 3 GGUF tensor descriptors, verifies the file digest and checks strides, shapes, byte counts and offsets. It counts tensor data once, excluding file padding. For eligible OLMoE and Qwen3 MoE layouts [14, 15], each layer exposes separate gate, up and down projections. A key consists of the layer number and local expert number. Nonexpert tensors stay on the ordinary loader path. Their payload need not equal their instantaneous physical residency.')
p('The backend intercepts the selected expert indices before a routed multiplication. It forms a unique set for the current batch and pins all hits before choosing victims. The direct path issues sector-aligned reads into three lanes and waits for each required completion before binding its pointer. The mapped path opens aligned file views. A private CPU plugin resolves each active row through a checked table. Backend visit counts, read completions, pool bounds and restoration of bindings are checked after execution.')
sub('3.2   Why a useful expert can miss every time')
p('Let L denote the number of routed layers, k the distinct experts per token per layer and C the number of slots. Between consecutive visits to any layer, the other L − 1 layers touch at least (L − 1)k different keys. For single-token decoding, global LRU cannot preserve a key when C ≤ (L − 1)k and each miss enters the cache. This bound assumes layer-specific keys and a complete sweep. It does not depend on how often an expert is selected in its own layer.')
p('For OLMoE, 15 × 8 = 120 exceeds C = 65. I age each integer counter f to floor(7f/8) at layer zero, then add 32 once per selected key in each group. Among unpinned slots, the smallest frequency loses first. The oldest access breaks ties. The counter persists across evictions within one request. No extra weight slots or guessed experts are needed.')
sub('3.3   Time and capacity accounting')
p('For a token, B is the sum of sector-rounded projection lengths on misses, including offset prefixes. With sustained read rate S and compute time G, an optimistic service time is max(B/S, G) plus nonoverlapped work. Serialized execution tends toward B/S + G plus overhead. Queueing, mixed block sizes, contention and page faults can make either estimate optimistic. Nested timers cannot be added as independent costs.')
p('The historical 4-deep random-read medians were 4.745 and 4.962 GB/s at two projection sizes. At 0.48778 GB per output, storage alone implies 9.73–10.17 tokens/s. Reaching 15 would require 7.32 GB/s at that traffic. The calculation excludes prompt processing. Mapped views can draw on cached pages, so the direct-read bound does not predict mapped throughput.')
h('4   Experimental design')
sub('4.1   Platform and models')
p('All live evidence came from MOHAMEDGAD, an Alienware Aurora ACT1250 with a Core Ultra 9 285, 24 cores, AVX2 and AVX-VNNI. Windows 11 Home build 26300 reported 31.71 GiB visible from two installed 16 GiB modules at 5600 MT/s. Models ran on the C drive, a WD PC SN740 NVMe SSD with NTFS and 512-byte logical sectors. The USB hard drive held the checkout. No GPU ran inference. No observations came from SERVER-OAH.')
table(['File family','Layers','Experts','Weights GiB','Routed GiB','Other GiB'],[[names[x['model']],x['metadata']['block_count'],str(x['metadata']['expert_count'] or 'dense'),*[f"{x[k]/2**30:.3f}" for k in ('payload','routed','otherWeights')]] for x in inv if 'payload' in x],'Measured GGUF payloads. The Qwen3 4B file was inventoried only. All files use Q4_K_M mixes.')
sub('4.2   Controls, workloads and counters')
p('A private MSVC C++17 build of the pinned llama.cpp b12774 backend [20] used four threads, greedy sampling and one sequence. The primary design crossed two prompts with five blocks of three fresh workers each. Seeds 4100–4104 shuffled direct LRU, direct decay and mapped LRU within a block. Each generated eight tokens at context 512, batch and microbatch 32. The greeting used 16 input tokens and the supplier arithmetic question used 32. The slot caps were 256 MiB, allowing 65 direct or 62 mapped slots.')
p('A binary stream stores a vocabulary width, generated IDs and the full single-precision score vector for every sampled position. I compare SHA-256 digests, prompts, outputs and available route arrays. The host monitor samples process and system counters around every 100 ms. Device reads span startup, prefill and generation for the entire drive. A worker clock excludes the parent’s model hash, application setup and admission wait.')
sub('4.3   Estimation and safety')
p('I compute differences within blocks, relative change as the mean of paired ratios minus one and descriptive 95% Student intervals for the mean difference. Dropping one block at a time checks sensitivity. A pilot planning rule, ceiling of (2.80 s / delta) squared, gives two pairs for a 0.25 token/s effect at both observed standard deviations. Five pairs remain preliminary. A new workload should use at least ten pairs and its own pilot.')
p('The supervisor reserves 6144 MiB, limits commit to 89% at admission and keeps 32 GiB free. A 28 GiB storage allowance enabled the later Qwen3 copy. Workers stop on pressure, cancellation or timeout. No cache flush or system paging change was imposed. Background activity continued.')


h('5   Replacement at a fixed memory budget')
fig('paired','Figure 1. Each line connects one shuffled block. Dark ticks mark medians. Left to right shows direct LRU, direct decayed frequency and mapped LRU. The low mapped result occurred in the first greeting block.')
work=[('hello','Greeting'),('confirm','Supplier')]
table(['Prompt','LRU','Decay','Mapped','Mean gain','SD','95% interval'],[[label,*[f'{V(k,f):.3f}' for f in ['lru','decay','mapped']],f"{V(k,'delta','mean'):.3f}",f"{V(k,'delta','sd'):.3f}",f"{V(k,'delta','low'):.3f} to {V(k,'delta','high'):.3f}"] for k,label in work],'Median decode rates and paired decay minus direct LRU, in tokens/s. Five blocks per prompt.')
sub('5.1   What changed with retention')
p('Direct LRU missed every decode request. Decay retained 191 of 1,024 greeting requests and 125 of 1,024 supplier requests. Aligned reads fell from 487.78 MB per token to 397.78 and 429.56 MB. All thirty workers matched their prompt-specific historical stream digest. Within blocks, route arrays and input and output IDs also agreed. Both prompts cleared the predeclared 10% demand threshold.')
p('Every direct comparison favored decay. Leave-one-out means ranged from 1.061 to 1.139 tokens/s for the greeting and 0.747 to 0.814 for the supplier. These intervals describe sensitivity to one run. They cannot measure sensitivity to an unseen prompt. The second workload gained less even though model, cache, thread count and decoding settings were identical.')
sub('5.2   Device traffic and elapsed time')
p('Median paired reductions in whole-device reads were 12.02% and 6.61%. The same counters include prefill, logging and other applications. Median worker duration changed from 2.641 to 2.407 s and 3.171 to 2.922 s. For the greeting, median first-token latency shifted from 1,004 to 1,020 ms. Faster decoding did not consistently accelerate the first token.')
p('Mapped views had the fastest medians. Their greeting reads ranged from a few cached accesses to a multi-gigabyte first block. The median peak working sets for direct decay and mapped views were 601 and 589 MiB on the greeting. Shared cached pages outside the worker can explain low device traffic. No system-wide memory saving can be inferred from this comparison.')
h('6   Locality, prediction and overlap')
fig('replay','Figure 2. A 128-output OLMoE route trace replayed with three pool sizes. All methods see the same pinned request sets. Offline eviction sees future requests. These are simulations of lookup hits.')
sub('6.1   A bound on the value of changing policy')
p('Across 12 traces, 11 policies and three budgets, the replay reproduced all measured 65-slot LRU hit counts. On the long trace, frequency decay yielded 2,727 hits and a score dividing frequency by one plus the layer occupancy yielded 3,083. An offline farthest-next-use comparator achieved 5,870. The latter optimizes misses for equal slots. Actual projections differ in bytes. None of these results establishes the latency of the layer-adjusted rule.')
p('The layer-adjusted rule redistributes retention toward underrepresented layers. It improved simulated hits on both short prompts as well. Secondary policies saw the same traces used to choose them. A separate live test is needed before switching the default. The supplementary tables retain every candidate, including those tied at zero.')
sub('6.2   The cost of predicting too early')
pred=[x for x in rows(a/'tables/predict.csv') if x['task']=='confirm8']
table(['Rule','Issued','Useful','Precision','Recall','Waste MB'],[[label,x['issued'],x['correct'],f"{100*float(x['precision']):.1f}%",f"{100*float(x['recall']):.1f}%",f"{int(x['wastedBytes'])/1e6:.1f}"] for x,label in zip(pred,['Previous token','Frequency','Conditional'])],'Supplier trace. At most two guesses per layer. Waste is predicted aligned bytes for unused experts.')
p('Conditional prediction used prior co-occurrences with the just-completed layer. It wasted 384.87 MB against 3,902.28 MB of demand, or 9.86%. All three rules failed the waste gate. The worker continued demand loading. These data reject these configurations for live use under the declared rule. They do not estimate a prefetch speedup.')
io=[]
for i in range(5):
    z=[read(raw/f'issue-{i}-{k}.json') for k in range(2)]
    assert all(x['result']['reads']==384 and x['result']['sampleCheck']==z[0]['result']['sampleCheck'] and x['plan']==z[0]['plan'] for x in z)
    vals=[x['result']['elapsedMs'] for x in z]
    io.append(dict(block=i,inline=vals[0],separate=vals[1],saved=vals[0]-vals[1],inlineWait=z[0]['result']['blockedMs'],separateWait=z[1]['result']['blockedMs']))
write(t/'issue.csv',io)
p(f"With the same 384 physical projection reads and sixteen synthetic 1 ms CPU windows, a separate issuer cut median elapsed time from {med(io,'inline'):.2f} to {med(io,'separate'):.2f} ms across five shuffled pairs. This replay supplies independent work by construction. Actual routing dependencies can prevent the same overlap during generation.")
h('7   Capacity across two architectures')
sub('7.1   The smallest tested pool')
p('Qwen3-30B-A3B has 48 routed layers, 128 experts per layer and eight selections per token. Its stored tensors comprise 18,550,716,416 bytes, including 17,553,162,240 routed bytes. One decode sweep requests 384 experts before reuse. At batch eight a group can require 64 live experts. The smallest pool supplied 87 direct slots and 82 mapped slots, with a measured maximum of 45 live on this prompt.')
caps=sorted(subset('capacity'),key=lambda r:(-int(r['cap']),r['mode']))
assert len(set(x['fingerprint'] for x in caps))==1 and len(caps)>=6
table(['Pool MiB','Path','Slots','Peak MiB','TTFT s','Tok/s','Read GB'],[[x['cap'],'Direct' if x['mode']=='M' else 'Mapped',x['slots'],f"{float(x['wsMiB']):,.0f}",f"{float(x['ttft'])/1000:.2f}",f"{float(x['tps']):.2f}",f"{float(x['deviceMB'])/1000:.3f}"] for x in caps],'Qwen3 MoE single probes. Peak denotes whole-worker peak working set. Read GB denotes drive-wide reads per request. TTFT measures time to the first token.')
p('The user text was “Hi” with a completed, empty thinking block in the chat template. Each run returned “Hello!” with token IDs 9707 and 0. All streams had the same digest across budgets. Both execution paths shared the CPU plugin and lazy loader. Their agreement checks data movement and policy changes, leaving common-mode implementation errors possible. The full Qwen3 model did not receive an independent upstream comparison.')
sub('7.2   What the capacity result means')
qsmall=next(x for x in caps if x['cap']=='256' and x['mode']=='M')
p(f"The 256 MiB direct path peaked at {float(qsmall['wsMiB'])/1024:.2f} GiB in the worker. Its expert pool was {100*256*2**20/int(qsmall['managed']):.2f}% of the routed payload. Dividing file size by pool size ignores shared weights, KV, temporary buffers and Windows file caching. Even the complete 17.28 GiB payload is below 32 GiB. Above-RAM execution and its performance cost remain unmeasured.")
p('The historical OLMoE 128-output screen measured 5.29 tokens/s at 256 MiB and 9.56 at 1 GiB on the direct path, one run each. It provides longer-generation context. Two Qwen3 outputs cannot establish sustained 2 tokens/s, a bandwidth plateau or an optimal budget. The fixed order, earlier checksum reads and changing page residency particularly affect the mapped timings.')


h('8   Reusing exact computational state')
fig('prefix','Figure 3. Each point is one matched prefix comparison. Lines span the observations, with ticks at medians. Preparation savings include validation. Prompt CPU savings cover work inside the worker.')
reuse=[(k,v) for k,v in s['reuse'].items() if v['prefix']['n']>=5]
def cell(v,k,d=1,scale=1):return f"{v[k]['median']/scale:.{d}f}"
table(['Context','Reused / input','State MiB','Save ms','Base ms','Warm ms','CPU saved'],[[k,cell(v,'prefix',0)+' / '+cell(v,'tokens',0),cell(v,'bytes',2,2**20),cell(v,'saveMs',2),cell(v,'baseMs',0),cell(v,'warmMs',0),cell(v,'cpuSaved',2)+'%'] for k,v in reuse],'Qwen2.5 0.5B medians from complete five-block configurations. Warm includes the external state check.')
sub('8.1   A repeat request in a new worker')
p('The dense control [18] received the word “harbor” repeated floor(context/3) times and a request to name it. Three new processes recomputed the prompt, created state and restored state. The save job preceded restore. Odd blocks placed the recomputation last. A trailing batch of one to 32 tokens was recomputed to preserve the same final arithmetic. Each job generated eight greedy tokens.')
p('The sequence file was closed between workers. Its digest and a key covering the pinned model, runtime binaries, full formatted prompt, batch, context, threads and sequence were checked before use. A changed prompt and appended state byte were both rejected in a separate test. The files lived in temporary storage and were removed after each block. Windows could retain the pages.')
sub('8.2   When does a saved prefix pay for itself?')
p('For write and sealing cost W and preparation savings D after validation, the first profitable reuse count is floor(W/D) + 1 for positive D. One reuse covered the measured serialization cost in the initial three configurations. At 1,376 reused tokens the median paired saving was 4.01 s. This result assumes the first request would have run anyway. Model verification, application startup and unrelated waiting are outside that calculation.')
p('Every retained triplet matched the full logit stream. The 8,192-context block lacked an admitted restore and was excluded. The experiment restores full state and does not establish longer context capacity.')
h('9   Task accuracy under a time budget')
sub('9.1   Fixed questions and independent scoring')
p('Twelve prompts covered arithmetic, logic, software debugging, Python, SQL, data analysis, document retrieval, English, Arabic, Egyptian Arabic, instruction following and business arithmetic. A fixed key graded trimmed responses after case folding and end-token removal. A correct answer embedded in an explanation failed. Each model had one opportunity per task, with at most 12 output tokens. Seed 4129 fixed the order.')
p('The original Qwen2.5 and OLMoE pair alternated order by task. After the SSD copy passed verification, I added a sequential Qwen3 MoE extension using the same questions and answer key. Batch eight replaced 32 because the 87-slot pool can safely accommodate at most 64 distinct selections at batch eight. The two Qwen models also differ in prompt template, architecture and training. This is an exploratory comparison of complete configurations.')
q=s['quality'];qmodels=['dense','sparse','qmoe']
assert all(q[k]['n']==12 for k in qmodels)
table(['System','Pass','By 120 s','Total s','TTFT s','s / pass','GB read'],[[names[k],str(q[k]['correct'])+'/12',q[k]['within120'],f"{q[k]['seconds']:.3f}",f"{q[k]['medianTTFT']/1000:.3f}",f"{q[k]['secondsPerCorrect']:.2f}" if q[k]['correct'] else 'n/a',f"{q[k]['deviceGB']:.2f}"] for k in qmodels],'One pass through the panel. Time sums supervised worker durations. TTFT is the median. Drive reads include background activity.')
sub('9.2   Two different efficiency rankings')
p('Qwen3 solved all four tasks passed by the smaller dense model, plus Python, Arabic arithmetic, logic, document retrieval and the median. The final correct answer arrived 0.609 s after the cutoff. Counting the full set, the gain was five answers. Counting only completions within budget, the gain was four. The added accuracy came with much longer preparation and a substantial increase in reads.')
p('The small model had the lowest cost per correct response. Its observed rate scales to 2,634 correct tasks per worker hour versus 269 for Qwen3. These extrapolations assume a continuing stream of similar questions. The timed panel offers no additional work after task twelve. Neither rate predicts an hour of application service. The timer excludes admission delays and parent-side file verification.')
sub('9.3   What the errors show')
p('OLMoE wrote “19 times 6 is equal to 114.” The arithmetic was right and the requested integer-only format was wrong. Qwen3 answered “old” on the regression question, explained SQL instead of returning a count and returned 2 for nine minus three in Egyptian Arabic. A single prompt per category cannot rank language competence. Model access improved this bounded score, but the design cannot isolate a causal effect of SSD management on answer quality.')
h('10   Controls, refinement and integration')
sub('10.1   Upstream and historical controls')
controls=subset('control')
if controls:
    def ctrl(mode,pol):return [x for x in controls if x['mode']==mode and x['policy']==pol]
    table(['Path','Blocks','Tok/s','Peak WS MiB','TTFT ms','Wall s'],[[label,len(z),*[f'{med(z,k):.2f}' for k in ('tps','wsMiB','ttft','wall')]] for label,z in [('Upstream map',ctrl('A','lru')),('Direct LRU',ctrl('M','pipe')),('Direct decay',ctrl('M','decay'))]],'Additional OLMoE greeting controls. Only complete blocks with matching endpoints are included. Values are medians.')
    p('The ordinary loader uses the stock runtime with the same worker settings. Its mapped pages can stay in the Windows cache. The process working set is useful for local budgeting, but omits pages retained elsewhere. Direct reads allow explicit admission at a cost in throughput.')
else:
    p('A contemporary full OLMoE control required 4,850 MiB above the reserve and did not complete a matched block. My mapped path uses the research loader. It cannot stand in for unmodified upstream inference. Consequently the comparison establishes no advantage over the strongest stock engine.')
p('The earlier Phase 1.5 frozen comparison reported 4.65 tokens/s for the original asynchronous path, 5.38 for direct binding and 7.05 for mapped views. Copy and protection time fell from 1,531.76 to 115.22 ms per request. These are historical medians from a different build. No new policy contrast pools those timings. Historical validators retain 16 divergent early trials and 17 failures or refusals separately.')
sub('10.2   Retaining a residual on disk')
p('I sampled 2,048 Q4_K gate blocks from OLMoE layers 0, 4, 8 and 12. Removing the low bit from each quantized nibble produced a 65,536-byte residual for 294,912 source bytes. Reading those bits and merging them restored every byte. The low representation still occupied the full allocation in this prototype. Its 229,376-byte packed size is an estimate.')
probe=pr['results'];methods=['high','low','random','activationProxy','sensitivityProxy','fittedProxy']
def err(k):return st.mean(x['rmse'] for x in probe if x['method']==k)
table(['Full','Truncated','Random','Activation','Sensitivity','Fitted'],[[f'{err(k):.5f}' for k in methods]],'Mean dot-product RMSE across three held-out slices. The last four selectors restore about a quarter of the blocks. Inputs are seeded Gaussian probes.')
p('A linear fit predicted error norm from the truncated blocks using the first half of the sample. It narrowly improved on ranking by block standard deviation. Synthetic inputs, contiguous samples and missing model activations preclude an inference-quality claim. I stopped before adding a precision policy to chat.')
sub('10.3   Ordinary application path')
integration=read(raw/'integration.json')
p('A disposable PostgreSQL fixture registered the pinned OLMoE file and used the Nexus chat preparation and worker lease. Complete and streaming calls returned identical text beginning with “Paris” followed by extra material. The streaming adapter delivered one completed text event. Non-greedy requests and an already-aborted request were rejected. A separate forced worker interruption was followed by a matching new run.')
p(f"The application prompt contained {integration['answer']['usage']['prompt_tokens']} tokens and took {integration['answer']['timings']['prompt_ms']/1000:.1f} s to prepare. This cost limits interactive use. The development-only flag is off by default. No production service, browser session or public API load test is represented by this fixture.")
h('11   Discussion and conclusion')
sub('11.1   Limits of the evidence')
p('One workstation, two short primary prompts and five repetitions per comparison support a local engineering decision. Routing is deterministic here, so repeating a prompt adds timing observations without adding new information about its expert distribution. OS caching, order, antivirus activity and competing applications affect the mapped and drive-level results. Thermal telemetry was unavailable. The 15-minute profile ended after 489 s with five completed probes, 19 busy skips and a memory refusal.')
p('An application can expose more model weights than it keeps in a worker’s current set. On this host, that distinction enabled a genuine 30.5-billion-parameter model in a small explicit expert pool. The model could also fit in installed memory. No experiment shows that the storage mechanism was necessary for access or that a file larger than installed memory would behave similarly.')
p('The panel distinguishes configurations on a narrowly defined goal. The 120-second ranking depends on task order, an output cap and whether more tasks remain after the short queue empties. A useful replication would choose a longer unseen queue, include natural explanations where appropriate and time from request submission through returned text.')
sub('11.2   Reproducibility and next experiments')
p('The archive carries source adapters against base revision 36bb132b, hardware and model manifests, exact test inputs, completed worker receipts, failure events, route traces, Python reductions and independent R estimates. The Windows runner separates host identity and stages. Results from the two hardware targets must remain separate. The companion appendix lists exclusions and scripts for rebuilding each table. Model files require separate acquisition.')
p('The most informative next test is independent stock agreement on the larger architecture, followed by a licensed artifact with more than 32 GiB of distinct tensor payload. The study should measure total host pressure, longer outputs, first-token delay and storage traffic with matched cold and warm regimes. A second experiment should compare layer-adjusted retention with decay on unseen traces and on the intended server.')
sub('11.3   Conclusion')
p('Layer traversal explains why global LRU lost every small-pool decode lookup in my OLMoE workload. Preserving frequent experts changed the demand placed on the SSD and improved direct decoding while retaining the output stream. Exact prefix restoration avoided substantial repeated work. Qwen3 answered more of the fixed tasks within the worker budget, while the small dense model returned correct answers at lower cost. These findings justify further study of constrained inference. They do not establish capacity beyond physical RAM.')
sub('AI Assistance Disclosure')
p('The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.')
refs=read(a/'bibliography/records.json')
for j,z in enumerate(refs):
    if j%10==0:h('References' if j==0 else 'References continued')
    by=z['by'].replace('{','').replace('}','').split(' and ')
    authorstr=by[0]+' et al' if len(by)>3 else ', '.join(by)
    url=z['url'];identifier='arXiv '+z['id'] if 'id' in z else ('Release 1715275' if z['key']=='llama' else 'DOI '+url.split('doi.org/')[-1])
    source=z['venue'] if z['venue']!='Preprint consulted' else 'Preprint, '+z['date'][-4:]
    line=f"[{j+1}]  {authorstr}. {z['title']}. {source}. {identifier}."
    block(line,'ref')
    out[-1]=out[-1].replace(tex(identifier),r'\href{'+url+'}{'+tex(identifier)+'}')
    doc.paragraphs[-1].paragraph_format.space_after=Pt(10)
if len(refs)!=20:raise ValueError('Review citations')
caption('The PDF links identify the versions consulted. The bibliography directory supplies the full BibTeX records, first posting dates and a comparison of the relevant implementations.')
out.append(r'\end{document}')
(m/'ATLAS.tex').write_text('\n'.join(out),encoding='utf8')
doc.save(m/'ATLAS.docx')
compile_pdf(m,'ATLAS')



slides=[r"""\documentclass{article}
\usepackage[paperwidth=13.33in,paperheight=7.5in,margin=.72in,top=.56in,bottom=.46in]{geometry}
\usepackage[T1]{fontenc}\usepackage{lmodern,graphicx,xcolor}
\usepackage{hyperref}
\hypersetup{pdfauthor={Mohamed Gad, MSDS},pdftitle={When recency fails in SSD-backed mixture-of-experts inference},pdfsubject={Sole author and principal investigator / Old Alex Hub, LLC / Orlando, Florida, USA}}
\definecolor{ink}{HTML}{153148}\definecolor{sea}{HTML}{006F65}
\setlength{\parindent}{0pt}\pagestyle{empty}\begin{document}\sffamily\color{ink}\raggedright"""]
def slide(label,head,body,foot,art=None):
    if len(slides)>1:slides.append(r'\clearpage')
    slides.append(r'{\color{sea}\large\bfseries PROJECT ATLAS \quad / \quad '+tex(label.upper())+r'\hfill NEXUSLLM 4.0 \quad / \quad \thepage\par}\vspace{.36in}')
    slides.append(r'{\fontsize{31}{36}\selectfont\bfseries '+tex(head)+r'\par}\vspace{.25in}')
    if art:
        slides.append(r'\begin{minipage}[c]{.60\textwidth}\includegraphics[width=\linewidth]{../figures/'+art+r'.pdf}\end{minipage}\hfill\begin{minipage}[c]{.36\textwidth}\raggedright ')
    for line in body:
        slides.append(r'{\fontsize{19}{24}\selectfont '+tex(line)+r'\par}\vspace{.22in}')
    if art:slides.append(r'\end{minipage}')
    slides.append(r'\vfill{\large\color{sea}'+tex(foot)+r'\par}')
slide('Research briefing',title,['Mohamed Gad, MSDS  /  Old Alex Hub, LLC  /  Orlando, Florida, USA','Can a small weight pool expose a larger model and improve the answers a desktop can deliver in two minutes?','Workstation study on a 32 GiB Windows PC with CPU inference and a single NVMe SSD.'],'1 January 2027    /    Draft for independent review')
slide('Mechanism','A popular expert can still miss every time',['OLMoE selects eight experts in each of 16 layers.','The intervening 15 layers introduce at least 120 distinct keys.','With 65 slots and global LRU, no expert survives until the next visit.'],'Archived 128-token trace    /    16,384 decode lookups    /    Offline uses future information','replay')
slide('Controlled test','Retention reduced reads at a fixed budget',[f"Decay cut aligned bytes per token by {V('hello','logicalPct'):.1f}% and {V('confirm','logicalPct'):.1f}%.",f"Mean paired speed rose {V('hello','pct','mean'):.1f}% and {V('confirm','pct','mean'):.1f}%.",'Mapped views led the medians with Windows caching active.'],'Five shuffled blocks per prompt    /    Eight generated tokens    /    All 30 endpoints matched','paired')
slide('Capacity','Two architectures ran with a 256 MiB pool',[f"Qwen3-30B-A3B contains {int(qsmall['payload'])/2**30:.2f} GiB of tensor data. The direct worker peaked at {float(qsmall['wsMiB'])/1024:.2f} GiB in the smallest test.",'The mapped and direct paths agreed on both sampled logit vectors, token IDs and routes. Both returned “Hello!”','A small process working set leaves system file caching uncounted. The full payload fits installed RAM.'],'Single probes    /    Shared backend    /    No above-RAM or sustained-speed claim')
slide('Reuse','An identical prefix avoids repeated computation',['One worker saved sequence state. A fresh worker checked the file and restored every position.', 'At 1,376 cached tokens, preparation saved 4.01 seconds at the median.','The test restored full KV state. Context capacity did not increase.'],'Dense Qwen2.5    /    Full-stream equality required    /    File cache uncontrolled','prefix')
slide('Utility','The best score came at a higher cost',[f"{names[k]}     {q[k]['correct']}/12 overall, {q[k]['within120']} correct by 120 s, {q[k]['seconds']:.2f} s total." for k in qmodels]+['The final correct Qwen3 answer missed the cutoff by 0.609 s. The smaller dense model used fewer seconds per correct answer.'],'Fixed task order    /    Maximum 12 output tokens    /    Worker clock excludes admission and file checks')
slide('Decision','Keep the experimental path opt-in',['Use the direct frequency rule where explicit expert residency matters. Keep ordinary inference as the default.','Reject the tested forecasts under the 5% waste rule. Conditional guesses wasted 9.86% on the supplier trace.','Next, verify a stock Qwen3 reference and a genuine above-RAM asset on separately measured hosts.'],'Evidence in the ATLAS manuscript, tables and acceptance report    /    No production deployment')
slides.append("\\clearpage\n{\\color{sea}\\large\\bfseries PROJECT ATLAS \\quad / \\quad RESEARCH BRIEFING\\hfill NEXUSLLM 4.0 \\quad / \\quad \\thepage\\par}\\vspace{.55in}\n{\\fontsize{29}{34}\\selectfont\\bfseries AI Assistance Disclosure\\par}\\vspace{.36in}\n{\\fontsize{19}{26}\\selectfont The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.\\par}\n\\vfill{\\large\\color{sea}Sole author and principal investigator  /  Mohamed Gad, MSDS\\par Old Alex Hub, LLC  /  Orlando, Florida, USA\\par}")
slides.append(r'\end{document}')
(a/'supplementary/Briefing.tex').write_text('\n'.join(slides),encoding='utf8')
compile_pdf(a/'supplementary','Briefing')
