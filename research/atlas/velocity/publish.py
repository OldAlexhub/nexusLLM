"""Parallel plain-text, editable Word, LaTeX and PDF manuscript from one set of results."""
from pathlib import Path
import platform,json,os,csv,math,statistics as st,re
assert platform.node().upper()=='SERVER-OAH'
import docx
from docx.shared import Pt,Inches,RGBColor
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import simpleSplit
from pypdf import PdfReader
from PIL import Image
def J(name):return json.loads(Path(name).read_text('utf-8-sig'))
def rows(name):return list(csv.DictReader(open(name+'.csv',encoding='utf8')))
title='Demand scheduling for CPU inference beyond physical memory'
author='Mohamed Gad, MSDS'
org='Old Alex Hub, LLC'
city='Orlando, Florida, USA'
disclosure='The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.'
meta=dict(title=title,authors=[dict(name='Mohamed Gad',credential='MSDS',affiliation=org,location=city,role='Sole author and principal investigator')],principal_investigator=author,status='Research draft',date='2027-01-02',disclosure=disclosure,base='ff6d4722a2ada301ff7b745b093bcd7df621a897')
Path('publication.json').write_text(json.dumps(meta,indent=2),'utf8')
Path('CITATION.cff').write_text(f'''cff-version: 1.2.0
message: "Please cite the ATLAS Velocity research draft."
title: "{title}"
authors:
  - family-names: "Gad"
    given-names: "Mohamed"
    affiliation: "{org}"
preferred-citation:
  type: report
  title: "{title}"
  authors:
    - family-names: "Gad"
      given-names: "Mohamed"
      affiliation: "{org}"
  institution:
    name: "{org}"
    city: Orlando
    region: Florida
    country: US
  year: 2027
  notes: "Sole author and principal investigator | {author} | {city}. {disclosure}"
''','utf8')
Path('VELOCITY.bib').write_text('@techreport{Gad2027Velocity,\n  author = {Gad, Mohamed},\n  title = {{'+title+'}},\n  institution = {'+org+'},\n  address = {'+city+'},\n  year = {2027},\n  type = {ATLAS Velocity research draft},\n  note = {Sole author and principal investigator | '+author+'. '+disclosure+'}\n}\n','utf8')
refs=J('primary.json')
def cite(i):
 x=refs[i-1]
 return f"[{i}] {x['first'].split(',')[0]} et al. {x['title'].split('] ',1)[1]}. arXiv {x['id']}."
def fig(n):return f'@figure{n:02}.png'
X=J('observations.json')
pages=[
[(title,[author,org+'   /   '+city]),('Abstract',[
 'I tested whether a 32 GiB Windows desktop could serve a 56.89 GiB sparse model fast enough for conversation. I retained the original routing and BF16 weights. Loading and attachment took less than a quarter of a second in the instrumented replay. Prompt evaluation accounted for nearly all time to the first token.',
 'On two archived questions, grouping expert requests by projection and staging only the selected rows reduced time to first content from 123.81 to 95.34 seconds and from 122.95 to 108.23 seconds. The generated IDs, routes and saved logits agreed with the archived results. The order was fixed and the file cache remained active. These observations justify replication, with no population estimate.',
 fig(2),X['abstract']])],
[('System and protocol',[
 'SERVER-OAH is a Dell OptiPlex 3000 running Windows 11 Pro on an Intel Core i5-12500 and a Samsung 860 QVO SSD. I used two 16 GiB DIMMs for the denominator. The operating system exposed 34,033,348,608 bytes. The 30,532,122,624-parameter Qwen3 mixture has 61,089,832,960 tensor bytes, or 1.777948 times installed memory. Both original shards passed SHA-256 verification in a combined 272.77 seconds.',
 fig(4),
 'I used CPU execution only, a 512-token context, a single sequence, greedy sampling and four inference threads unless varying thread count. The base experiment uses 32-token batches and 1280 MiB for slot views. No cache flush or prior answer was used. Other server processes remained active. The new worker excludes the redundant final traversal at a token cap.',
 'An exclusive campaign lock, a separate supervisor and a 30-second oversized admission screen protected shared resources. Limits were 1020 GiB of device reads, 156 GiB of writes, a minimum 96 GiB of free storage, a 20 percent physical reserve with a 6 GiB floor, and 89 percent of commit. The rolling traffic guard was 400 MB/s for 30 seconds. The process retained the prior four-thread ceiling.']),
 ('Three tracks',['Track A keeps original BF16. Track B covers fitting Q4 and projection compression. Track C requires both greater parameter count and verified above-memory execution. Results do not transfer automatically between tracks.'])],
[('Diagnosing the first token',[
 'The earlier age result of 122.95 seconds measured first selection. I reprofiled its companion arithmetic case. The 20 input tokens generated 7,528 recorded assignments across 48 layers, with eight experts per evaluated position and only the last position in the final layer. Layer-wise deduplication reduced this to 2,670 layer-expert pairs or 25.20 GB of logical expert rows.',
 fig(1),
 'The replay took 122.12 seconds to first content, of which 121.92 seconds belonged to prompt evaluation. Expert matrix intervals accounted for 108.60 seconds. They include execution, synchronization and page faults. The 30.01 GB of whole-drive reads include unrelated work. The first sample and content marker differ by less than one millisecond in this run.']),
 ('Clock boundaries',[
 'The native startup clock starts before model initialization, after argument parsing. Request computation begins after context creation. A separate external clock covers child launch through exit. The two-lane instrument records frame receipt and content notifications in the parent. No UI round trip was measured. I use successive non-stop content timestamps for generation and the full request window for user-visible throughput. Detailed segment and per-expert tables accompany the study.'])],
[('Storage and arithmetic bounds',[
 'Unbuffered reads at queue depth one reached 465.47 MB/s sequentially and 12.18 MB/s at random 4 KiB offsets during active calls. A reversible 12-expert layout test reduced calls from 36 to 12 and active service from 0.263 to 0.221 seconds. All reconstructed slices matched their checksums. The position, call size and order changed. I did not repack the full model.',
 fig(9),
 'For uncached bytes U at bandwidth B and work F at rate C, perfect overlap would still require at least max(U/B, F/C) under fixed rates [11]. At a sustained 400 MB/s, the observed expert payload alone represents 63 seconds if uncached. A single full routed decode step references 3.624 GB. To average one token per second, at least 89 percent of that traffic must be avoided before allowing for other reads.',
 'An offline farthest-next-use simulation on the two-pass sum trace needed 2.822 GB on the second pass at 139 slots and 0.491 GB at 512. These are logical misses, with future route knowledge and no OS cache. A four-thread FP32 matrix proxy reached 22.25 GFLOP/s for a single row. Clock and cache effects preclude treating a proxy as a guaranteed BF16 rate.'])],
[('Scheduling confirmed demand',[
 'I kept the causal order of layers. At each top-k callback the worker protects live rows, deduplicates IDs and prepares the three projections for all eligible tokens. The single-lane policy visits projections in the outer loop and file offsets in the inner loop. It offers only those mapped ranges to Windows, pacing requested bytes at 310 MB/s. The two-lane variant joins groups of up to twelve views at 305 MB/s during prompt evaluation. Single-token decode uses ordinary mapped access in that variant.',
 fig(10),
 'The single-lane sum finished in 109.26 seconds. The two-lane sum took 114.51 seconds and 103.16 seconds to first native content. Its parent observed first content after 104.35 seconds. The second lane did not improve on the single-lane observation. The age request completed in 122.11 seconds with the single lane. Different cache histories and concurrent work prevent assigning the entire difference to scheduling.']),
 ('Persistent public state',[X['prefix']])],
[('Generation and reliability',[X['generation'],fig(3),X['endurance']]),('Interruption and recovery',[X['failure']])],
[('Physical traffic per answer',[fig(5),X['traffic']]),('Correctness boundary',[
 'I compared the selected BF16 row against an independent scalar dot product for one output element per expert projection operation. All 288 samples passed the declared tolerance of 0.00002 times the absolute product sum plus 0.00001. The maximum residual used 2.29 percent of that allowance. The scalar evaluator rounds activations to BF16 and accumulates products in double precision.',
 'These checks share the address table and router inputs. They cannot certify full attention, every route probability, intermediate state or final output independently. Full conventional BF16 loading would exceed the admission envelope. Output digests establish agreement with the historical implementation family. The independently executed stock comparison uses a smaller model.'])],
[('Matched CPU control',[
 'On OLMoE, disabling the llamafile matrix path altered Arabic tokens and routes. With matching arithmetic the address-bound and conventional paths agreed on every saved logit, route and token in ten randomized blocks over five fixtures. The enabled build also reproduced the control prompt. Four threads gave the shortest total time across five requests. Two had a slightly higher post-first rate.',
 fig(6),
 'Stock elapsed time averaged 1.740 seconds versus 3.873 seconds for binding. The mean difference was 2.133 seconds. Grouping twice-repeated tasks into five units yields a conditional Student 95 percent interval of 1.322 to 2.944 seconds and a two-sided exact sign randomization probability of 0.0625. The exact test has only 32 sign patterns. Its smallest possible two-sided value exceeds 0.05.']),
 ('Prediction and verification',[X['speculation'],X['controller']])],
[('Track B  /  mixed representation',[
 'I sampled 18 projections in layers 0, 23 and 47. For each 64-value block I stored a half-precision scale and packed symmetric integer levels. The selection criterion was relative output error at most 2.5 percent on eight independent Gaussian calibration vectors. A further eight vectors were held out. This limited probe extends the storage comparison, using simpler methods than calibrated full-model quantization [9].',
 fig(8),
 'Nine projections selected six bits and nine selected eight. Storage fell from 56.62 to 25.66 MB. Held-out error averaged 1.545 percent, with one maximum of 2.506 percent. The mixed selection missed its worst-case target. Reconstructing the sampled blocks in Python took 0.319 seconds. The comparison measures reconstruction on this host. It cannot estimate a deployed low-bit kernel [13].']),
 ('Eligibility',['I did not substitute this representation in the BF16 model. Accuracy, model-level memory and perplexity for a full mixed model remain unknown. The separately available 18.55 GB Q4 model fits in installed memory.'])],
[('Reasoning assessment',[X['quality'],fig(7),X['essay']]),('Track C  /  more parameters',[
 'I verified bounded GGUF header ranges for public 80B, 117B and 235B candidates. The current binding adapter excludes the Qwen3-Next and GPT-OSS architectures. The 235B Qwen3 layout has matching projection names, with approximately 142.15 GB of tensor spans for Q4 and 88.01 GB for the lower-bit candidate. Either acquisition would compete with the reserved trials and validation budget. No larger model was run. The evidence supports no claim that extra parameters improve reasoning.'])],
[('Related work and limits',[
 'Flash-backed inference [1], trace-driven loading [2], learned SSD replacement [3], speculative decoding [4], mobile expert storage [5] and offload batching [6] predate this work. I use exact current-layer demand and a controlled CPU replay. Paged KV management [7] and sparse routing [8] address distinct components. Weight-stationary dataflow [12] motivates evaluating all eligible rows before eviction.',
 'Single-host scheduling noise, repeated tasks, changing cache state and mixed device traffic limit generalization. The fitting CPU comparisons cannot settle oversized stock performance. The monitor cannot partition all kernel time, identify per-process SSD bandwidth or establish thermal safety. I make no new-algorithm claim.']),
 ('Practical decision',[
 'Keep stock Studio behavior. The offline stream adapter separates event arrival from native content timing and leaves unverified model quality visible. For research, test bounded demand on longer held-out prompts, add an independent layer evaluator and replicate the comparison across cache states. The paper needs replication and author review before submission.']),
 ('AI Assistance Disclosure',[disclosure]),('References',[cite(i) for i in (1,2,3,4,5,6,7,8,9,11,12,13)])]]

last=pages.pop()
pages.extend([last[:2]+[('Reproducibility',['The evidence package includes the source, model manifests, admission policy, raw measurement receipts, per-layer and per-expert evidence, and analysis scripts. See REPRODUCIBILITY.md. No model weights or service data are distributed. The local research patch is based on NexusLLM ff6d472.','During preparation OpenAI Codex also assisted in drafting, analysis, visualization and document checks. The author should verify all claims and check the target venue for any additional disclosure requirements.'])],last[2:]])
pages[-1][-1]=('References',[cite(i) for i in range(1,len(refs)+1)])
def escape(s):
 return re.sub(r'([&%_#$])',r'\\\1',s)
md=[];tex=[r'\documentclass[10pt,letterpaper]{article}',r'\usepackage[margin=0.95in]{geometry}',r'\usepackage{graphicx}',r'\usepackage[T1]{fontenc}',r'\setlength{\parindent}{0pt}',r'\setlength{\parskip}{6pt}',r'\begin{document}']
doc=docx.Document();doc.core_properties.author=author;doc.core_properties.title=title
sect=doc.sections[0];sect.top_margin=sect.bottom_margin=Inches(.78);sect.left_margin=sect.right_margin=Inches(.88)
sect.header.paragraphs[0].text='ATLAS    /    VELOCITY                                  SYSTEMS RESEARCH    /    SERVER-OAH'
sect.footer.paragraphs[0].text='Old Alex Hub, LLC     /     Research draft     /     2027'
for style,size,color in [('Normal',11.5,'1B3041'),('Heading 1',16,'126A65'),('Title',24,'142E43'),('Header',8,'4A6672'),('Footer',8,'4A6672')]:
 s=doc.styles[style];s.font.name='Calibri';s.font.size=Pt(size);s.font.color.rgb=RGBColor.from_string(color);s.paragraph_format.space_after=Pt(6);s.paragraph_format.line_spacing=1.09
pdf=Canvas('VELOCITY.pdf',pagesize=(612,792));pdf.setAuthor(author);pdf.setTitle(title)
for j,page in enumerate(pages,1):
 if j>1:doc.add_page_break();tex.append(r'\clearpage')
 pdf.setFont('Helvetica-Bold',9);pdf.setFillColorRGB(.1,.32,.4);pdf.drawString(48,752,'ATLAS     /     VELOCITY');pdf.drawRightString(564,752,'SYSTEMS RESEARCH     /     SERVER-OAH')
 pdf.setStrokeColorRGB(.7,.8,.82);pdf.line(48,741,564,741)
 y=716
 for head,paras in page:
  main=head==title
  doc.add_heading(head,0 if main else 1)
  md.append(('# ' if main else '## ')+head)
  tex.append(r'\section*{'+escape(head)+'}')
  if head=='References':tex.append(r'\small')
  for i,line in enumerate([head]+paras):
   if i:
    if line.startswith('@'):
     path=line[1:];doc.add_picture(path,width=Inches(6.5));md.append('!['+head+']('+path+')');tex.append(r'\includegraphics[width=\linewidth]{'+path+'}\n')
     height=500*Image.open(path).height/1800;y-=height;pdf.drawImage(path,48,y,500,height);y-=12;continue
    md.append(line);tex.append(escape(line)+'\n')
    p=doc.add_paragraph(line)
    if head=='References':p.runs[0].font.size=Pt(10);p.paragraph_format.space_after=Pt(3)
   f='Helvetica-Bold' if not i or line==author else 'Helvetica'
   size=(23 if main else 16) if not i else (10 if head=='References' else 11.7)
   pdf.setFont(f,size);pdf.setFillColorRGB(*((.05,.4,.39) if not i and not main else (.08,.16,.24)))
   for part in simpleSplit(line,f,size,515):
    y-=size;pdf.drawString(48,y,part);y-=size*.36
   y-=5 if head=='References' else 9
  y-=4
 print(j,round(y));assert y>42
 pdf.setFont('Helvetica',9);pdf.drawString(48,30,'Old Alex Hub, LLC     /     Research draft');pdf.drawRightString(564,30,f'{j}     /     {len(pages)}');pdf.showPage()
pdf.save();doc.save('VELOCITY.docx')
Path('VELOCITY.md').write_text('\n\n'.join(md),'utf8');Path('VELOCITY.tex').write_text('\n'.join(tex+[r'\end{document}']),'utf8')
reader=PdfReader('VELOCITY.pdf');body=' '.join(' '.join(p.extract_text() for p in reader.pages).split())
assert reader.metadata.author==author and author in body and disclosure+' References' in body
assert docx.Document('VELOCITY.docx').core_properties.author==author



