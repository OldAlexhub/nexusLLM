# Operating limits

Use an isolated, operator-controlled local directory on a Windows NVMe volume. Defaults are conservative for the 32 GiB workstation.

| Setting | Default | Meaning |
|---|---:|---|
| NVNM_ROOT | LocalAppData/NexusResearch/nvnm | Dedicated binaries, staged models, results, transient verification, control files |
| NVNM_RESERVE_MIB | 6144 | Minimum available RAM target, can be increased |
| NVNM_COMMIT | 0.89 | Maximum admission fraction, capped at 0.90 |
| NVNM_STORAGE_MIB | 8192 | Logical file budget for the lab, including models |
| NVNM_DISK_GIB | 32 | Free volume margin, at least 20 GiB |
| --wait | 25 s | Per-job readiness wait, shorter for heavyweight baselines |
| --timeout | 180 s | Per inference child wall limit |
| --duration | 1800 s | Scheduling window per stage. A started trial has its own timeout |

Admission includes an estimate of additional demand, a CPU load check, commit headroom and disk space. The watchdog rechecks while the worker runs. Three pressure observations or an immediate emergency drop of 512 MiB below reserve, commit beyond 93%, STOP or timeout terminate the disposable worker. Sampling can miss spikes. External processes can consume RAM after admission. Available RAM was occasionally below 6 GiB even with no benchmark worker. No attempt was made to free another program's memory. The controller is not an OS-enforced quota. Calibration, compilation and inventory have distinct resource costs. Monitor free space during initial compilation and limit build concurrency. No automatic thermal claim or protection is possible with the missing sensors.

Create a zero-byte STOP file in the lab for an emergency stop. PAUSE suspends scheduling between inference trials. Clear a marker only after checking the worker has exited or is paused. Studio can resume its own active paused campaign. Cancellation leaves STOP in place deliberately. Windows locks serialize campaigns. Native workers are never detached by the runner. Results use individual atomic replacements and a separate failure journal. A crashed session may leave verification scratch files. Keep them inside the storage budget. Resume with the same command and the same inputs. A change of binary or tested source creates a different manifest.

Use one read-only source per model. The generated fixture is reused. Storage traffic is predominantly reads. Writing the initial verified staging copies, the fixture, build products, full validation streams, compact results and incidental Windows paging all consume writes. Clean evictions write zero weight bytes. No raw-device I/O, cache purge, OS configuration, system-wide page-file change, manual process eviction, overcommit experiment or model download is part of this protocol.
