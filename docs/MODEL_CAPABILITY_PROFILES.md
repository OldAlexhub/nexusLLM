# Model capability profiles

Use **AI Workspace → Model & tools → Routing preferences & evidence → Models**. Expand a model for the fingerprint, declared flags, plan, current eligibility, historical metrics and observed outcomes. An empty measurement array means unknown evidence.

## Source of each field

| Kind | Inputs and interpretation |
| --- | --- |
| Registered and declared | ModelRegistry ID, SHA-256, file size, GGUF architecture, quantization, context, parameter count, capability flags and approved adapter ID and SHA. Catalog flags are declarations. |
| Estimated | Active parameters scale the tensor count by active versus stored weight bytes. Worker preview includes KV cache, slots, prompt cache and process overhead. Busy fraction uses active plus queued work divided by slots. |
| Measured | Phase 1 first-attempt category counts, families, pass estimate, interval, partial credit, format adherence, citations, uncertainty, TTFT, generation speed, load latency, completion and sampled RAM and GPU values where present. Routing history shows observed execution failures separately from answer quality. |
| Unknown | Unsupported language claims, native tool use without declarations, structured reliability without relevant observations, unsampled device memory and missing scores. No invented category grades. |

The latest 12 successful laboratory runs of the same tenant and owner are considered. The server projects category, family and method from the suite and strips answers from first-attempt observations. It reuses Phase 1 `summarize`. A bounded process cache stores aggregates and comparison metadata for 24 completed run revisions per database. The API returns summaries without protected questions or answer keys. Evaluation files checked into Git do not silently populate a user's evidence.

**Eligibility** requires an enabled text model, installed runtime, existing file of the registered size, a compatible project allowlist or pin, available memory, adequate context and a compatible adapter. The training service revalidates approved adapter bytes. Non-text work uses separately authorized media skills. A completion-only checkpoint lacking a chat template cannot enter the chat shortlist. The pool retains final authority and can choose a smaller context under load.

**Matching** requires model ID, verified bytes, length, adapter ID and checksum, plus runtime stamp, context, threads, slots, temperature, top-p and output cap. The runtime stamp includes build, selected accelerator and the binary path, size and modification time. It is a change detector. Raw comparisons exclude support text, direct tools, specialists, judges, enabled thinking and structured responses. A newly observed different slot context causes a retry or refusal of the measured choice. Old observations without a runtime stamp are historical only. Keep model files immutable and re-import replacements.

The route maps Arabic, programming, mathematics, documents, memory, research, logic, planning and verification to corresponding Phase 1 domains. Every eligible candidate needs comparable evidence in the same run with matching sample counts and at least eight families. This minimum is a routing heuristic. Phase 1 has a separate and stricter test for a scientific claim of improvement. The routing objective uses the lower family-adjusted accuracy bound, completion, common adherence and research citation measurements, latency, context, queue, memory and switching cost. Without common evidence, the objective uses active capacity and cost estimates for everyone. Sorting utility measures policy preference, never intelligence. One eligible candidate is enough.

## Local comparison

| Model | Phase 1 Quick Check | Mean generation speed | Phase 2 use on the measured workload |
| --- | ---: | ---: | --- |
| Qwen2.5 0.5B Q4_K_M | 5/20 | 94.0 tokens/s | Two greetings |
| Qwen3 4B Instruct 2507 Q4_K_M | 10/20 | 16.1 tokens/s | Five constrained or analytical responses |

Three requests used the calculator. The prior [Quick Check](../benchmarks/results/phase1-quick.json) is underpowered for task-specific promotion. The [new CPU comparison](../benchmarks/results/phase2-live.json) deliberately starts with an empty evaluation database. It measures fallback heuristics. To obtain comparable evidence locally, choose the same base models in one Standard raw comparison. For a non-thinking, ordinary Balanced request use 0.5 temperature, top-p 1 and 1024 maximum tokens with matching context, slots and threads. Other profiles and projects have different settings. Exact matching can leave few applicable comparisons.

## Resource management

Server RAM, slots, maximum context, threads, idle unload, accelerator and optional oversized MoE handling remain in System Settings. A personal model RAM cap can only narrow admission. Keep adequate space for Windows and other applications. The worker estimate is not a hard process memory limit. The CPU test observed a larger working set than the model plan.

The existing worker pool serializes admission, reuses native processes, reduces context or concurrency, evicts idle workers and reaps inactive processes. Interactive routed calls join ahead of waiting background calls, in arrival order within their group. They never interrupt active work. Release the classifier lease before generation. A cold switch is penalized by the relative planned footprint. Worker load durations are recorded separately. Explicit preloading and the resource-guarded voice warmup remain available. Bundled CUDA and Vulkan launches on the routed path use native device fitting with a 1024 MiB target margin and the admitted context. Custom runtimes keep their own device defaults. No GPU result is claimed.
