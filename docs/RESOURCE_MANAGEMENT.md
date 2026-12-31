# Background resource policy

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
