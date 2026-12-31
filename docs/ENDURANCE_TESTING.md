# Endurance testing and owner acceptance

## What ran

The original [hour record](../benchmarks/results/phase10-endurance-hour.json) is a real elapsed exercise of the lifecycle development code during this engineering session. The workload ran beside model, browser and build work at varying times. It did not use a synthetic clock. An early attempt failed immediately because the fixture stored the wrong memory category for preference retrieval. The corrected run started over at zero. The running process picked up no subsequent source edits. A short mixed profile targets the later revision.

**One-hour result** · 3,600,010 ms elapsed, 60 completed conversation and preference checks, 12 distinct completed assignments, one application context restart and zero recorded errors. No sample showed a queued, failed or stalled job. The longest interval between samples was 61.467 seconds. There was no duplicate assignment ID. A separate crash drill checks duplicate external delivery in a controlled destination.

| Metric | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: |
| Analytical conversation path including any scheduled dispatch in the cycle | 49.52 ms | 155.41 ms | 168.89 ms |
| Memory lookup | 4.49 ms | 5.45 ms | 6.45 ms |
| Dashboard service read | 141.63 ms | 168.08 ms | 205.10 ms |
| Task completion | 181 ms | 1,391 ms | 1,391 ms |
| Host CPU | 28% | 37% | 48% |
| Host GPU | 3% | 8% | 38% |
| Process RSS | 141 MiB | 168 MiB | 178 MiB |

Database size rose from 14,259,903 to 16,086,719 bytes. Reported volume free space fell by 223 MiB. Process RSS started at 152 MiB and ended at 111 MiB. Minimum available host RAM was 948 MiB. Peak sampled GPU memory in use was 2,494 MiB. Separate model and browser runs contributed to pressure on this machine. Averages cannot guarantee capacity for larger models.

A separate [mixed smoke run](../benchmarks/results/phase10-endurance-smoke-mixed.json) lasted 120,011 ms. All 12 retrieval probes returned the expected number, including after a context restart. Generations took 2,449 ms initially and 1,786 ms after restart. The remaining calls ranged from 362 to 535 ms. Three assignments completed. The independent audit checked all recorded answers, assignment IDs and queue samples. This repeated fact measures consistency only.

Use elapsed wall time for service acceptance. A minute-level sample can miss short peaks, stalled work, transient failures and starvation. RSS measures the Node process. The CPU, memory availability, GPU and disk figures include unrelated host work. A simple first-to-last change cannot establish a leak. Jobs use local disposable databases. The one-hour workload tests an application context restart inside a continuing Node process. A [separate process-death drill](../benchmarks/results/phase10-crash.json) verifies lease recovery.

## How to repeat

Use a clean development checkout and a test-only local PostgreSQL installation. Keep existing evidence outside the results directory before repeating any profile. Disconnect external credentials. Confirm that the test database runner provisions an isolated database. Keep the host awake. Reserve free storage and record installed hardware and application versions.

| Argument | Actual target | Suggested use |
| --- | --- | --- |
| `smoke` | 120 seconds | Check assets, restart and sampling |
| `hour` | 3,600 seconds | Bounded interactive and operational workload |
| `overnight` | 28,800 seconds | Overnight assignments and morning report |
| `day` | 86,400 seconds | Time windows, storage and daily activity |
| `threeDays` | 259,200 seconds | Repeated workloads and queue behavior |
| `week` | 604,800 seconds | Owner review including workdays and weekends |

```powershell
$profileName = "hour"
node scripts/test-postgres.mjs --script --import tsx benchmarks/lifecycle/endurance.mjs $profileName
node --import tsx benchmarks/lifecycle/audit.mjs --endurance $profileName
node scripts/test-postgres.mjs --script --import tsx benchmarks/lifecycle/endurance.mjs smoke --mixed
node --import tsx benchmarks/lifecycle/audit.mjs --endurance smoke --mixed
```

The [driver](../benchmarks/lifecycle/endurance.mjs) checks analytical chat, preference retrieval, assignments every fifth iteration, experience processing, lifecycle maintenance, board reads, job health and a midpoint context restart. The sample target is once per minute or every ten seconds for smoke. The default arithmetic conversation uses a deterministic tool. `--mixed` adds local Qwen2.5 0.5B CPU inference, indexing, retrieval and a repeatedly scored synthetic fact. It requires the pinned local runtime and model in the [benchmark instructions](PHASE_10_ACCEPTANCE.md). Repetition measures operation and answer consistency. It cannot demonstrate learning.

To exercise study, training and evaluation under real pressure, use another isolated checkout on the same host and schedule the golden procedure during each approved maintenance period. Use a local separate database and dedicated scratch folders, retain individual run IDs, compare resource samples and preserve failed attempts. Run the interruption drill and one authorized backup in the maintenance period. Open the browser in that test installation, review receipts before and after closing it and compare daily briefing totals with raw records. Run supported language, tool and assignment checks during daytime activity. Review overnight boundaries, clock changes and restarts manually. No training data or release decision is shared between these drills.

## Interpreting failures

- Require the requested elapsed interval, completion flag, one recorded restart, successful chat and memory checks, completed assignments, unique IDs, expected sample count, no stalled or failed jobs, and a successful audit. Inspect long gaps, missed schedules, latency and queue depth separately.
- Investigate sustained process growth, overdue leases, duplicate side effects, storage exhaustion or missing artifacts. Compare source rows against reports. Check the worker registry and OS processes before retrying.
- Stop the run if privacy, data integrity or system availability is at risk. Preserve the incomplete result. A rerun begins a new interval. Never merge elapsed times into a longer uninterrupted result.

No eight-hour, 24-hour, 72-hour or seven-day result was collected in this session.
