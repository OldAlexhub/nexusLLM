# NEXUS 3.0 · Final engineering assessment

31 December 2026 · Development workstation · Phase 10 of 10

## 1 · Executive decision

**Keep the existing model. Hold release.** An authorized synthetic exercise linked a corrected mistake to graded practice, a real adapter, independent evaluation and an evidence-based rejection. Training changed weights. The experiment demonstrated no reliable increase in general ability. Controlled recovery, server-side assignments and ordinary local inference remain useful independently of candidate quality.

The branch adds an opt-in Studio Control Center and coordinating services. It does not change the official release number, deploy a server, replace desktop installations or activate a model in production. Mohamed Gad built NEXUS at Old Alex Hub, LLC. The model providers are credited separately in their respective model files and licenses.

## 2–5 · Scope, architecture, files and migration

The [ten-phase matrix](NEXUS_3_IMPLEMENTATION_STATUS.md) records the reviewed capabilities and gaps for each phase. The [architecture diagram](NEXUS_3_ARCHITECTURE.md) follows the actual service boundaries. The [file inventory](PHASE_10_FILES.md) and `git diff --name-status 18758eb HEAD` identify changes from Phase 9. Development checkpoints keep the review reproducible.

Migration [028](../apps/server/src/modules/db/migrations/pg_028_lifecycle.sql) adds the stop switch, owner policy, goals, versioned event outbox, consumption history, comparison links, reports, samples and backup receipts. Database fences apply to covered job and generation mutations. A populated prior schema was upgraded in isolation. The [downgrade script](../scripts/rollback-phase10.sql) discards Phase 10 state. Restore a verified installation copy for operational rollback. Never downgrade an active instance.

## 6–7 · Lifecycle and Autopilot

The existing leader runs a [local manager](INTELLIGENCE_LIFECYCLE.md). It ranks ready work against active requests, priorities, aging, windows, resources, consent, budgets and stop controls. Each grant lets an existing service admit work. Receipts record subsequent outcomes. Reference-only events are optional. Settings changes use optimistic concurrency. The [policy](AUTOPILOT.md) starts manual. [Campaigns](LEARNING_CAMPAIGNS.md) support personal or scoped objectives, scheduled review, limits, allocation changes, temporary priority and an optional follow-up experiment.

Scheduled analysis, practice, Training Center programs and champion competition retain distinct permissions. An operator can pause, inspect a receipt, redirect a learning budget or stop a category without asking the language model. The UI links to original services for specialized operations. Five rolling review periods, sample history, a timeline and selected English and Arabic commands are available. Supported actions have confirmation or a review path. This is bounded administration.

## 8–11 · Personalization, execution, experience and practice

- Personal context was saved and recovered. Companion, memory history, correction, deletion and project tests exercised cross-conversation use and scoping. A preference changes future context. Only optimizer evidence counts as a parameter change.
- The [operational exercise](../benchmarks/results/phase10-operations.json) held four tasks before admission, then completed them with no connected client and checked the briefing against database records. [Seventeen task scenarios](../benchmarks/results/phase10-acceptance.json) covered validation, files, corrections, browser or client boundaries, permission, quotas and interruptions. An earlier workbook attempt timed out under [contention](../benchmarks/results/phase10-contention.json). It remains recorded.
- The synthetic experience stream contained nine deliberately incorrect percentages and independently verifiable corrections. The final summary grouped 27 failures, 14 unknown outcomes and three verified outcomes. These correlated events cannot estimate an organic failure rate. A diagnosis identified percentage arithmetic and recommended deterministic calculation.
- The initial automated program waited for enough evidence. One reactive session and five other authorized mathematics sessions produced 20 real attempts. Individual review in the harness approved 14 eligible items. Six were ineligible. The selected split contained six training and two validation records. Neither practice grades nor memorized facts establish transfer.

## 12–16 · Training, parameter evidence and competition

| Observed field | Measurement |
| --- | --- |
| Training fixture | Verified Qwen2.5 0.5B Instruct original weights. Supervised LoRA, rank 4, learning rate 0.0003, 12 optimizer steps, 688 tokens |
| Runtime | Python 3.12.10, PyTorch 2.14.0+cu130, CUDA 13.0, RTX 5080 |
| Trainable parameters | 270,336 against 494,032,768 base parameters, 0.05472% |
| Integrity | Frozen fingerprint unchanged. Adapter fingerprints differ. Delta norm 0.93875044. Every recorded update norm positive. Checkpoint, optimizer state, adapter tensors and dataset digests rechecked locally |
| Validation loss | 1.8835984 → 0.2320039 on two records. The validation set is tiny |
| Adapter | 1,087,936 bytes. SHA-256 `7aa5853063adaa68b7634059a567a95ca442200eda557c066630648f10597b70` |
| Training cost | 3.469 seconds recorded by the trainer. Peak host 2,339,037,184 bytes and peak GPU 1,438,646,272 bytes. These figures cover the worker |
| Execution | Fresh llama.cpp candidate evaluation followed by a separate comparison with the same foundation. Full coordinated fixture 199.509 seconds |
| Target | Baseline 0/12, challenger 1/12 |
| General retention | Baseline 5/12, challenger 6/12. Challenger below the 75% floor |
| Decision | Both observed gains +8.33 percentage points, interval −42.70 to +54.36, paired p = 1. Eight responses reached the 64-token cap. Retained all rows. No recommendation or change to routing |

The [30-case matrix and 25-stage golden trace](PHASE_10_ACCEPTANCE.md) provide commands, joins and test boundaries. See the [raw experiment](../benchmarks/results/phase10-golden.json) and [audit](../benchmarks/lifecycle/audit.mjs). Development sample sizes fell below the ordinary requirements of 80 primary and 100 retention cases. No valid gain per training hour can be inferred.

[Controlled qualification](../benchmarks/results/phase10-recovery.json) used artificial scores in a different installation. Fifteen checks exercised contamination refusal, revoked authority, serialized activation, interrupted activation recovery, shadow probes, canary selection, unrelated fallback and rollback. One regression restored the affected slot. One missing artifact prompted recovery and a real baseline inference. These checks demonstrate control flow. They provide no evidence of a superior deployed model.

## 17–20 · History, compatibility, resources and latency

The preceding local audits rechecked 17 Phase 8 runs, 314 optimizer steps and two cycles, plus the Phase 9 rejection and 15 controlled checks. The new run used a different training history. Rejections on separate panels cannot be combined into a capability slope. The [history guide](INTELLIGENCE_EVOLUTION.md) explains comparable cohorts, uncertainty and bridge studies.

This Windows x64 workstation has a Core Ultra 9 285, 32 GB class RAM and RTX 5080 with 16 GB VRAM. [Training compatibility](TRAINING_COMPATIBILITY.md) lists verified methods and excluded configurations. SERVER-OAH is a separate Dell OptiPlex 3000 SFF, i5-12500, 32 GB RAM, 1 TB storage and Windows 11 Pro. It was not tested. Use one local machine at a time. A CPU inference result does not predict CUDA training cost.

The [seven-turn timing sample](../benchmarks/results/phase10-performance.json) used Qwen2.5 0.5B Q4_K_M, four threads and a single reused b12774 CPU worker. The synthetic prompts were short. Values below are milliseconds.

| Turn | First token | Total inference | Concurrent task |
| --- | --- | --- | --- |
| Cold | 2,287 | 2,641 | None |
| Warm | 353, 323, 315 | 714, 671, 669 | None |
| Overlapping | 309, 314, 321 | 686, 662, 683 | 2,295, 2,205, 2,165 |

The background tasks started after the first token. Generation ranged from 61.07 to 66.01 tokens/s. A synthetic document indexed in 129 ms. Five lexical queries took approximately 1–4 ms. A foreign tenant was denied. Seven board reads took 101–133 ms. There is no measured acceleration relative to an identical earlier workload. RAM pressure during the larger browser tests matters for any sizing decision.

## 21–24 · Privacy, restore, emergency response and endurance

[Privacy tests](PRIVACY_AND_GOVERNANCE.md) cover owner and tenant checks, rejected ambient requests, explicit consent, temporary conversations, scope revocation and protected content. The narrow backup exercise included one user, project, conversation, memory, assignment and model plus three settings and five reports. Four encrypted members were verified, restored in a fresh database and checked behind a stop fence. Appending damage to a member caused verification to fail. A representative isolated verification took 897 ms. A whole-machine restore with full weights remains an owner drill.

A [worker interruption](../benchmarks/results/phase10-crash.json) exited with code 71 after writing and before acknowledgement. Recovery through lease expiry took 15,042 ms. The outbox had two attempts and one receipt. Stale scheduled work recovered once. Exhausted work was held. Two cancellable handlers stopped, new work was refused and a new application context retained the stop. See [emergency controls](EMERGENCY_CONTROLS.md), [backups](BACKUP_AND_RESTORE.md) and [measured endurance](ENDURANCE_TESTING.md).

## 25–26 · Regression and build evidence

Use the [regression record](../benchmarks/results/phase10-regression.json) for file counts, original failure names, timestamps and reruns. The pre-change targeted baseline and the broad regression command covered different scopes. Counts overlap.

| Check | Result |
| --- | --- |
| Initial Phase 10 broad run | 1,036 passed, six failed across 83 files in 1,453.24 seconds. This checkout was still changing during execution. |
| Studio and unified projects | Both previously failed with explicit RAM refusals. Reruns passed 14/14 and 7/7 including dataset review, real training and isolated approval. The separate CPU checkpoint test passed again with ten steps. |
| Studio 2 | The original R request produced a table summary, leaving no download for restart verification. Unified language recognition now reaches the science tool. A further run suffered model admission failures. The next full Studio 2 run passed seven of eight, including live SearXNG, Python and R, OCR, specialist scope and restart downloads. |
| Hands-free voice | In low-memory runs the synthetic microphone produced correct replies but failed worker reuse. After bounded voice admission, measured short-clip limits and disabling CPU weight repacking on cold spoken loads, the targeted two-turn test passed with the same worker ID. The seven unrelated tests were filtered out for this retest. Fixture-to-speech took 12,359 and 7,102 ms. A physical microphone, continuous sessions, arbitrary text lengths and larger speech workloads remain untested. |
| Control Center | First browser run timed out after a rejected campaign submission. Isolated reruns passed. An intermediate race on rapid follow-up after a stop action was fixed. The final browser test checks the stop state and responsive tabs. All 28 focused tests passed, including the actual backup round trip and concurrent campaign launch. |
| Desktop and editor | The broad run passed companion, browser routine, VS Code sidebar, desktop download, local file, extension and chat checks. No fresh native installer acceptance on a second PC. |
| Final unit run | 929/929 passed across 48 files in 149.18 seconds on the final code revision. |
| Static and production build | TypeScript and `npm.cmd run build` passed, including backend, frontend, PostgreSQL migration and configuration validation. The 734.65 kB minified Studio entry chunk triggered a size warning. Route-based code splitting should be evaluated. |
| Installation rehearsal | [72/72 checks passed](../benchmarks/results/phase10-installation.json) on code commit `a666027`, after an earlier 72/72 rehearsal. Included a clean Git archive, locked installation, restricted database role, migrations, compiled Python and R, scheduler handoff, configuration, database backup and isolated recovery. |
| Endurance | The [one-hour sample](ENDURANCE_TESTING.md) recorded 60 answers, 12 assignments, a context restart and zero errors. The later two-minute mixed probe returned the expected value 12 times. No multi-day inference or training soak. |

All six original failing cases passed on targeted reruns. There was no second uninterrupted full-suite pass on the final revision. The [voice measurements](../benchmarks/results/phase10-voice.json) use generated local Kokoro audio and real transcription after conversion to mono 16 kHz PCM. The longest measured clip used approximately 1,012 MiB for voice generation. Cold speech now avoids CPU repacking on the tested b12774 build. Test compatibility again when changing the runtime or model.

Reproduce the broader checks with `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd test`, `node scripts/test-postgres.mjs tests/unit` and the [targeted commands](PHASE_10_ACCEPTANCE.md). The Nexus preflight passed with the expected local warning about ignored development files. Always rehearse from a clean Git archive. No live provisioning was performed.

## 27 · Authenticated browser captures

The screenshots use a disposable account and real controls. Any values represent that test installation only.

[Overview](images/lifecycle/overview.png) · [Scheduling and limits](images/lifecycle/policy.png) · [Mobile recovery](images/lifecycle/mobile.png)

## 28–32 · Installation, remaining work and readiness

Follow [install](NEXUS_3_INSTALLATION.md), [upgrade](NEXUS_3_UPGRADE.md), [owner operation](NEXUS_3_USER_GUIDE.md) and [administration](NEXUS_3_ADMINISTRATION.md). Begin in manual mode. Verify local chat and restoration. Then authorize selected maintenance and low-risk server tasks, one chat slot, a conservative OS reserve and an off-hours practice window. Initially disable external actions, automatic training and promotion. Review one synthetic study and its export before considering a bounded experiment. Keep inference, training and comparison on the same authorized host.

The [known limitations](NEXUS_3_KNOWN_LIMITATIONS.md) and [release and owner checklist](NEXUS_3_RELEASE_READINESS.md) define blocking conditions for continuous, personal and enterprise use. No general release is recommended.

## 33 · Research priorities

1. Establish representative, independently held multilingual and coding panels, matched baseline identities and adequate power. Include abstentions, truncated responses and retention effects.
2. Compare tool and retrieval repair with adapter training using equivalent tasks, time budgets, cost and owner interventions.
3. Measure worker residency, interactive tail latency, resource pressure and interruption rates on the actual Dell across multiple days. Validate failure recovery with a representative archive.
4. Evaluate long-term memory corrections, ambiguous entities, historical project scope and real consent withdrawal. Verify destructive and external actions independently before expanding automation.
