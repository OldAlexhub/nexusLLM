# System health

Control Center → Overview reads current resource and job state. Recovery exposes recent host samples, training prerequisites, worker receipts and an on-demand storage scan. Refresh checks the current state without asking a model. A visible Control Center polls every 15 seconds. The server samples at most once per minute when a policy is due and keeps up to 90 days of samples. No active policies means no scheduled host history. A missing reading is unavailable.

| Symptom | First check | Safe action |
| --- | --- | --- |
| Low free memory, queued inference | Free RAM, model estimate, slots, active exports, speech reservation | Defer training. Reduce context or chat slots. Let interactive work finish. |
| GPU reading absent | Local driver, supported runtime and first device availability | Use CPU-compatible models. Do not treat missing telemetry as available GPU capacity. |
| Training unavailable | Runtime, matching original weights, licenses and training consent | Inspect Training Center diagnostics and authorized example counts. |
| Worker heartbeat older than 90 seconds | Job ID, attempts, process and database connection | Preserve diagnostics. Check the leader lease before restarting the service. |
| Failed event | Delivery version, owner, failed receipt | Correct the consumer or input and replay one failed reference. |
| Low disk or partial scan | Actual data volume, accessible roots and PostgreSQL growth | Defer optional work. Review storage and backup receipts. |
| Rejected challenger | Paired comparison, floor, retention and confidence | Preserve the approved model. Review cause and sample size. |

Host samples include other applications. RSS covers the Node process. Native workers and GPU memory must be interpreted separately. A successful dashboard query confirms a working application session and database path. It does not verify every optional dependency, archive or hardware component. A database outage requires operator intervention.
