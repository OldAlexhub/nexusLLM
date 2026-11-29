# Research Methodology: Nexus Adaptive Inference Engine

**Primary research question:** how can we maximise useful LLM intelligence and inference performance on limited
consumer hardware without changing model correctness unnecessarily?

## 1. What counts as success

A result must show a measurable advantage in at least one dimension, without unacceptable degradation in the others:

| Dimension | Definition | Primary metric |
|---|---|---|
| **Higher speed** | Same model, same hardware, faster | Decode tok/s, prompt tok/s, time to first token |
| **Lower memory** | Same model and quality, less physical RAM | Machine-wide physical memory attributable to inference at equal speed |
| **Greater intelligence** | Better task outcomes within the same hardware budget | Task accuracy (code tests passed, math correct, retrieval-grounded answers) |
| **Greater accessibility** | More capable AI on cheaper hardware | Largest model quality usable at ≥ an interactive threshold on a given budget |

Each report names the dimension it claims and shows the others. **Memory efficiency is not speed** and **model size
is not quality**: a 30B model at 0.2 tok/s is not an accessibility win over an 8B model at 8 tok/s unless the 30B
model produces measurably better task outcomes for the user's purpose.

**Interactive threshold (working definition, revisable):** decode ≥ 5 tok/s and time to first token ≤ 10 s for a
1,000-token prompt. Below this a configuration is called "runs", not "usable".

## 2. Baselines

1. **Strongest upstream baseline:** unmodified llama.cpp at the pinned commit, with the best upstream settings found
   by sweep (load mode `mmap`/`none`/`dio`, threads, flash attention, `--n-cpu-moe`/`-ot`, KV type where accuracy
   allows, speculative types where they help). Never the defaults alone.
2. **Same-toolchain baseline:** for engine modifications, the same source built with the same compiler and flags
   without our changes. The official release (Clang) is a reference point, not the comparison.
3. Every comparison uses identical hardware, weights, quantization, context length, prompts, generation length,
   sampling, threads, memory budget and correctness requirement.

## 3. Workloads

`benchmarks/workloads/standard.json`: coding, reasoning, conversation and long context. All are original prompts.
Generation is greedy with a fixed length (`ignore_eos`) and the prompt cache off. **Synthetic-token tools
(llama-bench) are used for kernel throughput on dense models only**, because MoE routing, and so I/O, depends on real
content.

## 4. Measurement

| Quantity | Windows source | Linux source |
|---|---|---|
| Process working set, private working set, private bytes | `Win32_PerfRawData_PerfProc_Process` | `/proc/pid/status` |
| Process page faults, I/O read bytes | same | `/proc/pid/io` |
| Machine available memory, standby, system cache, committed | `Win32_PerfRawData_PerfOS_Memory` | `/proc/meminfo` |
| Pagefile use | `Win32_PageFileUsage` | swap in `/proc/meminfo` |
| Physical disk reads, hard page-ins | `PhysicalDisk(_Total)`, `Memory\Pages Input` | `/proc/vmstat`, `/proc/diskstats` |

**Memory budget claims** are made on machine-wide accounting, not process working set: a Windows working-set limit
pushes mapped pages to the standby list, which still occupies RAM. A run "fits in X GB" only if (a) private bytes plus
resident mapped bytes ≤ X, (b) the run is repeated inside an environment that actually limits physical memory to X
(Linux cgroup v2 `memory.max`, a VM, or a machine with X GB), and (c) disk reads per token are reported.

**Cold vs warm:** *process-cold* = first request after the engine starts (the OS cache may still hold the file);
*file-cold* = first request on a never-read copy of the model file, or with Direct I/O; *warm* = later repeats.
Flushing the Windows standby list is a global change and is **not** performed without authorisation.

**Statistics:** at least 3 repeats (5 for headline claims); report median, mean, standard deviation and coefficient
of variation. A difference smaller than the measured noise of that configuration is not an effect. Count-based
metrics (bytes read, cache hits, page-ins) are reported alongside timings because they are immune to scheduling
noise.

## 5. Correctness

* Optimisations meant to be exact (caching, prefetching, streaming, layout changes, scheduling) must produce
  **byte-identical greedy output** and identical logits within float rounding (`llama-perplexity --kl-divergence`
  against the baseline: KL ≈ 0, top-1 agreement 100%).
* Optimisations that change numerics (quantization, KV compression, approximate attention) are evaluated separately
  on task accuracy and perplexity, and labelled as accuracy-affecting.
* Predictions (expert prefetch) never alter routing; the gate's actual top-k is always used.

## 6. Safety on shared machines

`benchmarks/lib/system.mjs` refuses to start when available memory < requirement + 4 GB reserve or the CPU is
> 20% busy, and aborts a run if machine-wide available memory falls below 1.5 GB. The development workstation also
runs a live Nexus Server: heavy runs happen only when the preflight passes, and workstation numbers are development
evidence, not target-hardware results. Final validation runs on the i5-12500 Nexus server only in authorised
windows, without interrupting its services.

## 7. Reporting

Raw result files (`benchmarks/results/*.json`) carry the environment (CPU, OS build, power scheme, engine build and
commit, model SHA-256), preflight state, per-run timings, output hashes and resource summaries. `docs/BENCHMARKS.md`
only transcribes from those files. A table and its data file must agree; if they don't, the data file is right.

## 8. Predictor and simulation validation

NXTR v3 records prediction start and completion for P1 (previous layer output), P2 (previous layer FFN input), and
P3 (output two layers earlier). A fetch cannot be issued until prediction completes. The evaluator rejects a
prediction finishing after its target routing event. Trace parsing rejects duplicate records, partial records,
invalid dimensions and expert IDs. Prefill submission is limited to one physical microbatch, and last-layer row
pruning is mapped to the last token of that batch. Decode records must cover every layer for every generated token.
The collector requests an output at each prefill microbatch boundary; its prefill timing is not a stock-default
llama-server prefill comparison.

For actual set A and the first m ranked predictions P, precision is |A intersection P| / |P|; recall is
|A intersection P| / |A|. Report actual prediction count, activation count, false positives/negatives, and coverage.
P1 does not cover layer zero. Baselines using earlier tokens update their histories only after producing that
token's prediction. Repeated runs are reliability checks, not independent prompts. The m-selection rule uses
only the tuning split. Dataset aliases with identical rendered prompts are rejected across splits.

Prediction-only byte figures are **potential payload bytes**, before residency filtering. Actual simulated
prefetch I/O counts aligned tensor reads after cache filtering and divides these into useful and wasted reads,
including unused entries at the end. A late prefetch is not a cache hit. Pending reads reserve cache memory and
cannot be evicted. Demand staging, dense weights, f16 KV, buffer reserve, policy metadata and predictor weights
are budgeted separately. Buffer and metadata amounts remain explicit modeling assumptions, not measured native
allocator peaks.

The timing simulator uses one FIFO storage device at queue depth one, with read latency for each tensor slice.
It charges predictor CPU time and computes intersections of modeled compute and I/O intervals. It omits OS file
caching, CPU contention, native scheduling overhead, prefill, and physically enforced memory limits. The
no-explicit-cache simulation reads every demanded expert and is **not** a llama.cpp mmap performance baseline.
Classical Belady is a separate optimal miss-count reference for equal-size serial accesses. For unequal sizes,
the reference relaxes all entries to the smallest actual aligned size, producing an optimistic miss-count bound.
It is not a weighted-object optimum or a latency bound for concurrent or pinned-layer execution. The adaptive policy selector uses
tuning-set estimated latency with a 2% margin before enabling prediction; this is an experimental selection rule,
not a validated native controller.

Native correctness artifacts contain every sampled token ID and the full vocabulary logits before each greedy
sample. Require nonempty text, the requested generation length, token agreement and finite logits satisfying
`abs(a-b) <= 1e-6 + 1e-6*abs(a)`; also report byte identity and maximum absolute error. Untraced/traced/untraced
runs use the same weights, compiler, repack setting, context, threads and verification-output path behavior.
Logit capture overhead is shared by all three arms. These gates verify numerical preservation, not task quality
on a coding or reasoning benchmark.

Publish the first repeat's compressed traces, rendered prompts, tensor metadata, hashes and raw collection
reports. Keep full logit artifacts local (large), with comparisons recorded in each report. Simulation and
predictor evaluation are reproducible from the bundle without loading model weights. Native repetition still
requires the checksum-pinned model and CPU build.
