# Measured CPU tuning

In **System Settings → Administrative assistant → Measured CPU tuning**, choose a verified small chat model and select **Measure CPU settings**. The application compares allowed thread counts, records real output and timing, and leaves resource settings unchanged. Review a recommendation before applying it. The existing **Review previous settings** control can undo the change. Raw measurements can be downloaded without using a terminal.

The probe supports CPU mode, an enabled model no larger than 1 GiB, a maximum 2 GiB memory reservation, and two to eight configured CPU threads. It tests one thread, half the current thread limit rounded up, and the current limit, removing duplicates. Two fixed prompts run in ascending and then descending thread order, with a separate worker restart and warmup for each block. Each measured answer uses seed 42, temperature 0, a 2,048-token context, one slot and up to 64 output tokens. Worker startup and warmup are excluded from the decode score; individual wall times are also recorded.

The result must contain every paired sample, at least 16 output tokens each, valid timing, and matching output text hashes and token counts for each prompt. A different thread count is recommended only when it improves **every paired sample by at least 5%** against the current-thread probe. If the current thread count is fastest, the recommendation is to retain it. No recommendation is produced when outputs differ, timing is missing, or apparent gains are inconsistent.

The probe uses a separate worker and reserves its estimated memory through the existing engine budget. It never enables oversized loading. Available system RAM and process working-set memory are monitored; low available memory, excessive process memory, unavailable memory measurements, permission revocation, cancellation or the two-minute deadline stop the probe. The ordinary 1.5 GiB application reserve remains in force. These estimates and sampled observations are not a hard OS memory sandbox or a proof of larger-than-RAM inference.

Only one probe may run across application instances. Each is protected by platform permission, CSRF and a rate limit. Applying a result rechecks the settings revision, hardware fingerprint, model checksum and runtime checksum, and refuses measurements older than seven days. It changes only the thread setting, with transactional audit and undo. Existing workers continue; new worker allocations use the chosen value. No production service is stopped or reconfigured by a local development benchmark.

## Workstation measurements, 29 November 2026

Qwen2.5 0.5B Q4_K_M, upstream llama.cpp b12774 CPU, Intel Core Ultra 9 285, four-thread cap, 3,072 MiB application budget. All twelve paired samples retained the same output text and token counts.

| Threads | Decode tokens/s | Relative to current four-thread probe |
|---|---:|---:|
| 4 | 70.90 | 1.00× |
| 2 | 41.05 | 0.58× |
| 1 | 28.11 | 0.40× |

The recommendation was to **keep four threads**. The probe reserved 929,183,436 bytes, observed a maximum process working set of 540,868,608 bytes, and observed at least 8,251,527,168 bytes of available system RAM. Its reservation was released and resource settings remained unchanged. A separate real browser run exercised measurement, explicit review, apply and undo.

This is a short, shared-workstation tuning run with warm model-file cache. It does not establish a universal optimum, an improvement over the current configuration, an original Nexus inference optimization, or SERVER-OAH performance. Larger contexts, other models, concurrent users and changing machine load require separate measurements.

[Raw samples, output hashes, timing, model/runtime/source hashes and memory observations](../benchmarks/results/2026-11-29T18-05-55-140Z-cpu-tuning.json).

For engineering reproduction with the existing verified runtime and model:

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/cpu-tuning.mjs
```

This reproduction uses disposable local PostgreSQL, does not download models, and does not apply its recommendation.
