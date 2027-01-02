# Experimental design

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

The endpoint is useful inference under a memory constraint. A faster answer that changes the token sequence is reported separately from an exact reproduction. Results from different machines, models, and workloads stay separate.

## Controls

Use the archived 12 fixtures shuffled once with seed 4129. Qwen3-30B-A3B Q4_K_M has a 512-token context, four CPU threads, prompt batch and microbatch 8, greedy decoding with an end-of-generation stop and a ceiling of 12 tokens. Apply the original ChatML template and empty think block. Trim output at either terminal marker, strip outer whitespace and compare case-insensitively against the frozen target. Report token IDs and SHA-256 of the complete NXLG stream in addition to grading.

| Arm | Process and data path | Admission |
|---|---|---|
| A | Stock b12774 mmap, original CPU backend, no expert pool | 19,128 MiB plus reserve |
| B | ATLAS M pipe, asynchronous direct reads, LRU victim order | 1,934 MiB plus reserve |
| C | ATLAS M decay with counters aged by 7/8 per traversal | Same as B |
| D | C with one process and model, fresh context and sampler for every request | Same as B |

Alternate C/B order by question. Run D as a separate stream in the original order. No instruction to the worker contains a future request. A startup includes an application-cold process with uncontrolled OS cache state. Only later D requests are worker-warm. Do not flush caches. The OS may retain mapped pages following checksum validation. Device counter windows cover the process including shutdown. Within a stream count the device total once and use differences of cumulative expert counters. Sampled logical process counters are lower bounds. Timing outside internal model timers includes launch, communication, serialization and shutdown.

## Safety and screening

The initial screening allowance is 1 TiB of aggregate device reads plus writes during inference, including failed attempts and OLMoE checks. This is an engineering choice for screening. Downloads, hashing and compilation occur outside measured windows. Poll at approximately 100 ms, with 1 GiB stop margin. Do not launch another trial with under 40 decimal GB remaining. The disk counters include unrelated activity and are used conservatively for stopping. Retain a 6 GiB physical reserve, 89% commit ceiling, 32 GiB free disk floor, 28 GiB lab quota, original model-specific estimates, CPU admission check, STOP and PAUSE. Admit only a healthy local SSD. Restrict experiments to the server. Stop on missing counters, memory pressure or timeout. Never infer SSD wear from a volume status.

## Interpretation

Track Qwen worker-cold and worker-warm values separately. Compare per-question outcomes by identifier. The CSV bootstrap intervals resample question rows 5,000 times with seed 177. These describe variation across the panel conditional on this execution. A persistent stream induces dependence. Its intervals are exploratory. They cannot replace randomized independent repeats. The p95 uses nearest rank, variance uses n−1. Only count a whole-panel repeat when all tasks finish. Screen for token equivalence before evaluating efficiency. Subsequent holdout evaluation uses 100 frozen synthetic tasks, including 10 warehouse questions with a shared long prefix. Exclude these from training and tuning.

## Metric definitions

Let D denote attributable physical read bytes, S tensor payload bytes, E aligned expert bytes, T generated tokens including termination, P prompt tokens, C correct answers, L wall seconds and M peak working set in MiB.

| Quantity | Calculation |
|---|---|
| Correct answers per GB | C × 10⁹ / D |
| Generated tokens per GB | T × 10⁹ / D |
| Device amplification | D / S |
| Read redundancy | Repeated payload bytes / total expert payload bytes in the specified window, keyed by layer and expert |
| Useful computation proxy | (P + T) × 10⁹ / D, tokens per GB, without equating prompt and decode FLOPs |
| Correct answers per minute | 60 C / L |
| Memory and traffic | Report (M, D / 10⁹) jointly and C × 10⁹ / (M D) in correct answers per MiB·GB |
| Marginal residency benefit | (D at smaller pool − D at larger pool) / increase in allocated MiB |
| Alignment overhead | Aligned bytes − payload bytes |
| Expert amplification | E / S, independent of device attribution |

Device-wide deltas are contextual. Never substitute them for D without process attribution. Use unbuffered expert transfer quantities as separately labeled endpoints. A hit saves an application read request. It does not establish the number of NAND bytes saved.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
