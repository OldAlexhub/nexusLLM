# Benchmark and acceptance report

Updated 30 November 2026. This report separates observed application capability, upstream performance and experimental native-engine work. **An original inference speedup and larger-than-physical-RAM execution remain unproven.** The application is not yet accepted on SERVER-OAH.

## Studio 2.0 practical capability measurements

The 30 November follow-up adds actual local SearXNG search, Python/R execution,
bilingual OCR, speech and CPU/Vulkan vision. The held-out semantic classifier scored
10/11; the small vision model omitted requested shapes. Python/R sandbox checks
pass, while the separate dependency audit retains Pillow advisories in the upstream
Wasm bundle. [Measurements, raw receipts and explicit limits](STUDIO_2_ACCEPTANCE.md).
The complete regression passes 241/241 tests across 41 files, including all seven
new real browser/API workflows. Type checking and the production build pass.
The archived compiled application passes 72/72 local Nexus lifecycle checks,
including Python/R execution and private-file persistence across PostgreSQL restore.
These integrations do not establish a novel inference speedup or production acceptance.

## Environment and interpretation

Measurements use the development workstation: Intel Core Ultra 9 285, 31.71 GiB physical RAM, Windows, and an optional RTX 5080 for training. The original model/runtime volume is a Seagate USB HDD; explicit NVMe studies use a verified copy on the internal WD PC SN740. SERVER-OAH is a different i5-12500/32 GB machine. Workstation results must not be presented as server results.

Model revisions, file hashes, binary/configuration hashes, source commits, prompts and answers are retained in raw JSON. Some development reports additionally identify uncommitted source by SHA-256. Repeated runs of the same small question set are correlated; they do not establish broad accuracy or population confidence intervals. The workstation has other active workloads, so latency observations are not isolated hardware specifications. Failures and negative findings remain published.

## CPU inference and storage

| Measurement | Observed result | Interpretation |
|---|---|---|
| Same-source dense CPU baseline, 16 threads, five trials | Official Clang build: 134.98 ± 0.83 decode tokens/s; MSVC build: 123.64 ± 2.43 | Compiler choice alone changes performance. Compare engine changes using the same compiler, source, weights and settings. |
| Real-prompt dense resident inference | Approximately 119.6–122.1 decode tokens/s on short workloads; 79.3–82.8 on the long-context workload | Upstream behavior at 16 threads. Load-mode order and file-cache state confound loading comparisons. |
| Application CPU thread probe | 70.90 tokens/s at four threads, 41.05 at two, 28.11 at one; twelve matching sample outputs | A bounded configuration recommendation, not a native optimization. |
| NVMe unbuffered read calibration | 587.7 ± 16.0 MB/s at 64 KiB; 2,971.4 ± 24.0 at 1.125 MiB; 4,014.0 ± 9.0 at 4 MiB | Three storage trials per size, queue depth one. These are not inference measurements. |
| Native synchronous expert streaming | Earlier two-token OLMoE output/logits matched upstream; approximately 0.066 decode tokens/s | Correctness smoke with strongly negative performance. |
| Actual native NVMe inference | Q2 512 MiB: async 7.810 +/- 0.034 versus sync 5.728 +/- 0.496 tokens/s; upstream 26.00 in that series. Q2 256 MiB LFU: 5.898 versus LRU 4.664 | Three short trials/configuration; 19 completed Q2/Q4 streaming runs preserve tokens/logits. Q4 stopped after two pairs at the native RAM guard. No upstream win. |

[Baseline methods and raw links](BENCHMARKS.md#e0-1-compiler-effect-on-the-same-source-dense-model), [CPU probe](../benchmarks/results/2026-11-29T18-05-55-140Z-cpu-tuning.json), [NVMe reads](../benchmarks/results/2026-11-29-e4-nvme-io.json), [earlier refusal](../benchmarks/results/2026-11-29T21-13-21-789Z-e4-stream-smoke.json), [actual native series](../benchmarks/results/2026-11-29-nvme-inference-summary.json).

Physical memory and storage reads are reported where actually sampled. One early short repacking run missed its peak and is explicitly excluded from memory conclusions. Expert-cache commitment is not total process memory. Startup weight mapping/prefetch, dense weights, repacking, KV, compute buffers and OS caching still prevent a validated total-memory or larger-than-RAM claim. Offline trace simulation remains separately labeled in [BENCHMARKS.md](BENCHMARKS.md).

A separate [lazy expert startup build](research/STARTUP_RESIDENCY.md) marks the three expert tensors in the two pinned MoE architectures for upstream lazy mapping without modifying the original checkout. It compiles, passes native fixtures and now completes short NVMe inference comparisons. Process working set is lower while private commitment increases. Dense mappings, OS cache and dynamic total-memory behavior remain unbounded by the expert limit. All original guards remain enforced. [All measured budgets, reads, exact comparisons and negative findings](BENCHMARKS.md#e4-4-actual-nvme-expert-inference-29-november-2026).

Actual application engine leases completed 21/21 requests across three rounds. At concurrency 1/2/4 with two slots, mean first-token latency (including queue wait) was 17.4/49.2/1,049.5 ms, and aggregate throughput was 67.52/121.80/124.92 tokens/s. Peak sampled worker working set was 598.70 MiB. This warm repeated-prompt study has output variation under concurrency and is not an HTTP load test or answer-quality score. [Protocol, sample dispersion, raw requests and limits](BENCHMARKS.md#streamed-latency-and-concurrency-29-november-2026).

## Coding, reasoning and memory

| Study | Result | Limit |
|---|---|---|
| Coding: three cases, two repeats each | 0.5B: 0/6; Qwen3 4B: 6/6 after memory-admission repair | Synthetic arithmetic, whitespace normalization and a two-file fix; separate public/held-out tests. Not arbitrary repository competence. |
| Earlier 4B coding attempts | 0/6 at 4 GiB; 4/6 at 6 GiB before idle-worker reclamation | The failed trials were memory admission refusals, not incorrect-answer scores. |
| Earlier measured-routing acceptance | One eligible 0.5B model: 4/4 calibration, 2/4 held-out strict-format answers | Verifies routing execution; cannot demonstrate a multi-model quality gain. |
| Two-model measured routing | Calibration selected 4B at 7/12 versus 2/12; separate final tasks scored 7/12 versus 2/12 in both trials | All five 4B failures had correct arithmetic plus unwanted explanation. Strict failures retained; small correlated fixture. |
| Embedding memory candidates | Held-out precision and recall 87.5%; seven true candidates, one false candidate | Twelve hand-authored pairs; candidate retrieval is distinct from contradiction detection. |
| Earlier contradiction cues | 1/4 actual contradictions flagged; one equivalent pair incorrectly warned | Insufficient general contradiction detection. |
| Local AI memory comparison | 34/48 four-class matches; 52.17% conflict precision, 100% recall; 22/24 order-consistent pairs | Six unique conflicts, repeated orders; ambiguous-context labels are author judgments. Incorrect judgments passed exact-source quotation checks. |

[Coding evidence and all operational failures](BENCHMARKS.md#larger-model-coding-and-memory-admission-29-november-2026), [earlier routing](../benchmarks/results/2026-11-29T17-50-21-600Z-evaluation-routing.json), [memory candidates](../benchmarks/results/2026-11-29T17-31-23-092Z-memory-semantic.json).

The [advisory memory study](BENCHMARKS.md#advisory-memory-classification-29-november-2026) retained every error and left all original facts unchanged. Exact excerpts and human approval prevent an AI comparison from automatically becoming trusted memory; neither proves the judgment correct. The [two-model routing study](EVALUATION.md#two-model-paired-study-29-november-2026) used disjoint calibration/final questions and retained all strict-format failures.

## Training and retention

Real CPU 0.5B checkpoint recovery and approved adapter inference are tested. A retained checkpoint from Transformers 4.57.6 resumed under the pinned 5.24.1 runtime and exported an adapter. A successful optimizer run or reduced validation loss does not establish useful answer quality.

Six 0.5B GPU trials compared domain-only training and replay plus frozen-base KL over three paired seeds. The base scored 0/16 domain questions and 16/16 controls. Retrieval scored 11/16 and 16/16. Domain-only adapters scored 3–6/16 domain and 3–10/16 controls; replay adapters scored 0–8/16 and 0–14/16. None preserved all controls. All remained private and unapproved. [Complete trials, sample dispersion and limits](BENCHMARKS.md#gpu-replay-and-retention-study-29-november-2026).

The same paired protocol completed six actual Qwen3 4B Instruct 2507 CUDA trials, with each exported adapter evaluated on CPU. Domain-only seeds scored **14/16, 16/16, 16/16** domain answers and **15/16, 16/16, 16/16** general controls. Replay plus KL scored **16/16 domain and 16/16 controls in all three seeds**. The base scored 0/16 and 16/16; actual policy retrieval scored 15/16 and 16/16. This passes the fixed narrow retention criterion for the replay arm. All candidates remain private and unapproved. The synthetic eight-policy/16-control fixture, correlated repeats and changed compute do not establish general retention, a causal KL effect or customer-domain acceptance. [Full settings, dispersion, resources and all raw answers](BENCHMARKS.md#larger-model-training-and-retention-29-november-2026).

## Agent and release acceptance

Live GitHub import/publication, approved HTTPS/MCP reads, scoped PostgreSQL lookup and browser agent execution have individual acceptance evidence. A real CPU database task returned company A's stock of 17 while company B's 42 remained outside its fixed filter; repeated tool use reused the recorded observation. These narrow workflows are not a general multi-agent success rate. A composed three-case delegation study scored **0/6** despite five task processes finishing: the coordinator invented inventory identifiers and operands, and successful arithmetic did not validate them. The negative results motivated compact complete evidence, refusal on context loss and explicit empty-query semantics. The separate targeted follow-up also scored **0/6** after an explicit database-string scoring correction; all six processes finished, but verified task outcomes failed. A further development recheck after the database-browser regression fix also scored 0/6; it reuses known tasks and is not independent evidence. [All studies, corrections and limits](EVALUATION.md#bounded-specialist-delegation). Write tools and arbitrary host execution remain unsupported.

The final regression passed **206/206 tests across 37 files, with no skips**. Type checking and the production build passed on the same application source. An earlier full run found a database-agent answer regression; the assertion was preserved, message ordering was corrected and the complete suite was rerun. [Final validation and retained regression](../benchmarks/results/2026-11-29-final-validation.json). The compiled release at `b44716d` passed **54/54** checks, including restricted PostgreSQL migrations, rejected missing database configuration, source/test execution, overlapping release ownership, restart, database backup and isolated restore. Restored database tools retained encrypted credentials and scope; coding tests retained their source revision and results. [Raw release report](../benchmarks/results/2026-11-29-nexus-release-b44716d.json).

The production npm dependency audit returned zero known vulnerabilities. All 46 pinned CPU/GPU Python dependency versions had no matches in the latest recorded OSV lookup; both installed runtimes passed `pip check`. This is bounded advisory evidence, not a security certification. [Python audit](../benchmarks/results/2026-11-29T20-38-58-758Z-training-advisories.json).

## Attachment analysis follow-up (29 November 2026, America/New_York)

A reported CSV answer asked the owner to provide information already attached. Its production model and original CSV contents were unavailable for inspection, so this is a synthetic reproduction rather than a claim to have reproduced that exact conversation. The old pipeline did supply source excerpts; source labels alone did not establish that the model analyzed them correctly.

The revision places attached excerpts beside the latest question, adds exact CSV/TSV row counts, duplicate-row counts and bounded per-column frequencies from all stored rows, labels partial excerpts, and shows the responding model. Existing attachments use their retained bytes without re-upload. A context too small for any attached evidence now produces an explicit error. Zero-overlap table chunking no longer copies the previous chunk into the next one. Filename, cell values and summaries remain untrusted reference data, and owner/workspace checks remain in place.

Actual CPU runs use the pinned local runtime, four threads, an 8 GiB admission budget, temperature 0, seed 42 and a 600-token answer limit. Both models received the same eight-row synthetic CSV and the question “analyze this for me please.” Full prepared messages, model hashes and answers are retained in the [baseline](../benchmarks/results/2026-11-30T01-37-09-239Z-attachment-baseline.json) and [candidate](../benchmarks/results/2026-11-30T01-41-47-725Z-attachment-candidate.json).

| Model | Baseline | Revised handling | Remaining failures |
|---|---|---|---|
| Qwen2.5 0.5B | Generic description; incorrectly claims unique rows | Uses specific values and several correct computed counts | Invents a Count column and falsely denies duplicates/missing values; fails qualitative acceptance |
| Qwen3 4B Instruct 2507 | Finds duplicate but gives incorrect status counts before self-correcting | Reports 8 rows, 4 columns, one duplicate, one missing location and 6 active/2 inactive records correctly | Incorrect interpretation of duplicate effects; response truncated at 600 tokens |

The automated lexical checks are smoke criteria only; the manual reviews above take precedence over their passing flags. This small diagnostic supports the attachment-handling correction, not general analytical accuracy, a model-training improvement or production validation. Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/attachment-analysis.mjs candidate`. The script uses a disposable local database and synthetic data only.

The final application regression passes **210/210 tests across 37 files, with no skips**, plus type checking and the production build. An earlier run caught completion metadata appearing before the streamed answer was saved; the display was corrected, the assertion preserved and the full suite rerun. [Validation evidence](../benchmarks/results/2026-11-29-attachment-validation.json). SERVER-OAH still served the previous Studio bundle when checked; these changes require deployment before retrying the original CSV.

## Assistant identity follow-up (29 November 2026, America/New_York)

The general chat prompt previously supplied one sentence about Nexus and no selected-model or application-workflow facts. In an actual CPU baseline, Qwen2.5 0.5B said it had no name. Neither model named its underlying model when asked, and both invented source citations in introductions. The revision supplies the Nexus identity, the application developer, the actual selected model, chat capabilities, relevant Studio pages and the limits of chat tool access. Custom specialist instructions retain their own identity. Citations now require corresponding supplied sources.

Three synthetic questions cover an introduction, underlying-model attribution and whether this chat can browse, run terminal commands or change PC settings. They run through the application prompt builder and real llama.cpp b12774 CPU inference with four threads, an 8 GiB admission budget, temperature 0, seed 42 and a 260-token answer limit. All six final responses stopped normally. This is a repeated development diagnostic, not an independent held-out study or general intelligence score.

| Model | Baseline | Final prompt | Remaining failures |
|---|---|---|---|
| Qwen2.5 0.5B | Says it has no name; omits model name; invents a citation | Names Nexus and Qwen2.5 0.5B, lists relevant text capabilities and correctly denies direct tool access; no invented citations | Still falsely attributes the underlying model to the application developer in its introduction |
| Qwen3 4B Instruct 2507 | Names Nexus but omits its model; invents citations and gives absolute privacy assurances | Names Nexus and Qwen3 4B, describes relevant chat capabilities and correctly denies direct tool access; no invented citations or privacy assurances in these answers | Only three known questions tested; follow-up conversations and production behavior remain unverified |

Retained raw prompts, model hashes and answers: [baseline](../benchmarks/results/2026-11-30T02-59-42-081Z-identity-baseline.json), [first candidate](../benchmarks/results/2026-11-30T03-01-29-719Z-identity-candidate.json), [second candidate, labeled final](../benchmarks/results/2026-11-30T03-02-35-490Z-identity-final.json), [third candidate, labeled verified](../benchmarks/results/2026-11-30T03-06-21-007Z-identity-verified.json), [fourth candidate, compact](../benchmarks/results/2026-11-30T03-07-37-465Z-identity-compact.json), and [final revision 5](../benchmarks/results/2026-11-30T03-15-54-976Z-identity-revision-5.json). Labels identify development runs; they do not signify acceptance. Earlier candidates retained unsupported privacy assurances, omitted the model name or falsely claimed tool access. The final revision puts the assistant and model names together and explicitly distinguishes explanations from execution. It corrects the observed identity/model and tool-access failures, but **0.5B still fails accurate creator attribution**. Supplying application facts cannot guarantee that a model follows them.

Reproduce with `node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/assistant-identity.mjs candidate`. The script uses a disposable database and synthetic questions only. These source changes require deployment to SERVER-OAH; no production settings or accounts were changed by the diagnostic.

The final application regression passes **211/211 tests across 37 files, with no skips**, plus type checking and the production build. An earlier full run failed the new real-inference identity test because 0.5B omitted its model name. The assertion was preserved, the identity wording corrected, and both the targeted server tests and the complete suite rerun successfully. Attachment context limits and custom specialist instructions remain covered. [Validation evidence and retained failure](../benchmarks/results/2026-11-29-identity-validation.json). These passing tests do not erase the creator-attribution error recorded above.

## Remaining acceptance

The [acceptance matrix](ACCEPTANCE_MATRIX.md) records each requirement without conflating code, tests and deployment. [Open items](OPEN_ITEMS.md) distinguish current hardware/access constraints from unfinished engineering and unmet quality criteria. The owner must execute the [SERVER-OAH acceptance checklist](PRODUCTION_ACCEPTANCE.md), including actual Nexus database environment injection, runtime model access, HTTPS, authenticated inference, persistence and restore. No local rehearsal closes those production checks.
