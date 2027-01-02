# Background resource policy

## Interactive model memory

Model admission keeps the larger of 1,536 MiB and 15% of physical RAM in reserve. On a 31.7 GiB host that is about 4.76 GiB. A loading worker counts against the budget immediately. Only ready workers count as already resident when estimating available capacity. After an idle eviction the engine checks the budget again. A CPU chat worker can skip weight repacking and use a smaller prompt batch if the estimated second copy would exceed the remaining budget.

The idle sweep checks for pressure every ten seconds. Below the larger of 1,536 MiB and 12.5% free RAM, it can release the oldest unused workers until free RAM reaches the reserve. Recently used workers have a ten-second grace period for follow-ups. Active, queued, pending and starting workers stay protected. The regular idle timeout still applies. These are admission and cleanup targets. Other applications, active requests and operating-system caches can still raise total system usage above 90%.

## Phase 10 coordination

The [policy layer](AUTOPILOT.md) ranks scheduled categories before individual services apply their own limits. Heavy work waits behind active inference, a model queue, held resources, CPU or GPU pressure, insufficient RAM and data-volume reserve. Low power defers managed training and comparison. Training checks its remaining daily allowance before writing a snapshot. Study time is estimated from updated study records, so a study spanning a day boundary can overcount. A grant is limited to the current minute. It is an admission decision, not operating-system preemption.

Start with at least 4096 MiB free memory and disk reserves and adjust upward for real weights and data. On constrained hosts keep CPU slots low, serialize training and browser workloads and monitor native process RSS separately. A new spoken worker requests one slot and up to 4096 tokens of context to leave room for speech. Cold CPU speech workers disable weight repacking and use a physical prompt batch of 128 on the tested llama.cpp build. This trades potential throughput for memory headroom. Already loaded workers are reused if eligible. A cold chat worker can wait up to six seconds for transient pressure if its minimum configuration fits the configured ceiling. Speech gets a two-second grace period before idle eviction. Training can retry admission for twenty seconds. Short speech synthesis up to 96 characters reserves 1,280 MiB. Transcription up to 15 seconds reserves 1,152 MiB. Longer voice requests retain 1,536 MiB. Windows enforces the corresponding job limit. Three [local Kokoro and recognition measurements](../benchmarks/results/phase10-voice.json) cover ordinary English phrases only. The safety reserve still takes precedence. A short voice context may persist until the worker is unloaded.

See [measured timings](../benchmarks/results/phase10-performance.json) for a small CPU GGUF cold turn, three warm and three overlapping turns, work completion, lexical retrieval and board reads. Do not generalize those numbers to a larger model or a different machine.

## Assignment reservations

P0 belongs to interactive requests. P1 is urgent, P2 foreground, P3 background, P4 scheduled and P5 optional maintenance. Assignment ordering improves for each minute in the ready queue. Model reservations defer ordinary background work when workers are busy. The existing engine manages loaded models, queue admission, inference slots, context limits, idle reclamation and external reservations. Long inference already running is not forcibly preempted.

Task Center → Settings controls per-owner and project limits. The scheduler dispatches up to three assignment jobs. Runtime admission checks each applicable policy, a single active operation group per explicit project and conflicts with other tool reservations. Parallel input readers share a bounded group. The export renderer and sandbox retain their independent concurrency checks.

| Measurement | Enforcement |
| --- | --- |
| Global CPU delta from OS counters | Best-effort admission target |
| Free RAM, operation reservations and worker estimates | Admission checks. Local runtime reservations protect inference capacity. No universal RSS ceiling. |
| NVIDIA utilization and free and used VRAM | Best effort when the system NVIDIA utility is present. Missing telemetry is unknown. |
| Disk | Free space on the server working volume plus SQL accounting of actual artifact bytes, serialized per owner. PostgreSQL on another volume must be monitored separately. |
| Time | Signal-based operation timeouts, cumulative runtime, overnight inference allowance, attempt caps and deadline checks. Synchronous work can finish before an abort is observed. |

The assignment clock defers routine work during active training or evaluation jobs. Existing memory maintenance sees assignment activity. Phase 5 never enqueues training. Use the [live workload](../benchmarks/tasks/live.mjs) and [measured results](PHASE_5_ACCEPTANCE.md) to distinguish process RSS, model estimates, system utilization and one paired latency sample. Do not extrapolate a single interactive turn to a throughput guarantee.
