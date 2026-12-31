# Private training schedule

Automatic training starts disabled. An authenticated training manager must authorize each program. In the main Training Center, review the local base, example source, limits and consent. Empty study selection allows matching future approvals. Selected studies constrain the pool. Stop a program from Overview. Updating personal learning permissions disables existing programs. Retain explicit permission to resume any stopped work.

| Mode | Behavior |
| --- | --- |
| Manual | Run once using reviewed settings and Academy examples. The legacy manual JSONL route remains separate. |
| Guided | Use the setup defaults and compatibility checks, then explicitly authorize one experiment. |
| Scheduled | Admit training during Phase 5's configured night window in its IANA time zone. |
| Data | Wait for enough approved examples and a new dataset digest. |
| Weakness | Match a supported non-Academy Phase 6 weakness within the selected capability and require a linked training example. |
| Optimize | Compare variants of a frozen snapshot under [search limits](HYPERPARAMETER_OPTIMIZATION.md). |

The Jobs leader dispatches the planner outside HTTP. Resource samples include active inference, queue state, CPU, RAM, disk and first-device GPU telemetry. Hardware pressure defers automatic admission. The training worker enforces memory reserves and timeout. The scheduled window is rechecked at job start. With the checkpoint policy a running job requests a pause after window closure. Otherwise an admitted run can finish within its budget. Explicit resumption is required after interruption. Night settings are shared with background assignments. CPU/GPU utilization limits govern admission and are not OS throttles.

Experiment J used a short real UTC window on a running PC and polled the same due method from the isolated harness. The harness approved verified synthetic practice and enabled the schedule. It issued no direct training request. The initial resource and evidence waits, training and independent evaluation are in [the log](../benchmarks/results/phase8-cycle.json). Full overnight endurance, sleep/wake and multi-day contention remain unverified.
