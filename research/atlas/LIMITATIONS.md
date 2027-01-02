# Limits and excluded observations

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

- **Hardware.** Only MOHAMEDGAD ran. Whole-drive reads, commit, file cache, CPU activity and paging reflect a shared desktop. Temperatures were unavailable. Process peak working set, peak private allocation and managed bytes measure different quantities. Fragmentation and system-wide weight residency were not directly isolated.
- **Baselines.** The new OLMoE mapped path uses bounded views. It cannot substitute for the full upstream runtime. The fresh upstream arm repeatedly failed admission. Historical agreement and the shared Qwen3 backend cannot rule out a common error. No independent stock Qwen3 reference was available.
- **Failures.** The append-only [event journal](results/MOHAMEDGAD/failures.jsonl) includes individual failures, skipped budgets and parent-stage summaries. A control failure can appear twice. Do not count lines as independent trials. One greeting and three Qwen3 task admissions later completed. The original validation stage was refused for RAM, followed by a successful direct validation. The [partial 8192 block](results/MOHAMEDGAD/partial-reuse-8192-0-738a0e406755f680.json) contains two workers without restore. It is excluded from paired summaries. Initial setup, waiting and diagnostic attempts outside the runner were not all journaled.
- **Sampling.** Short runs and visible archival routes support mechanism studies. Interval estimates address within-prompt variability only. The 12 tasks are hand-specified, with one test per domain and no independent human panel. The Arabic phrasing is potentially ambiguous. Truncation, exact formatting, templates, model generation and batch sizes affect outcomes. A worker-hour extrapolation is not an hour of service.
- **Capacity.** I never measured the counterfactual system-wide RAM use for a full resident copy of Qwen3. Small explicit residency does not show that any tested model required offloading. No duplicated or padded data are counted. The 2 and 4 GiB extensions lacked sufficient admission headroom, larger budgets were not established, and the implementation rejects pools above 8 GiB. No locally verified input crossed physical RAM.
- **Duration.** Admission and cancellation checks establish selected failure behavior. Endurance did not reach 15 minutes. Longer tests were not started. No server, production, autonomous deployment, flash-wear, energy, end-to-end browser or multi-tenant reliability conclusion follows.
- **Artifact scope.** The compressed historical records and fresh digests allow consistency checks. Per-token raw logit binaries, temporary KV state, model weights and the private runtime are excluded. Regenerating full logits requires the model files and native toolchain. The remote publication literature and exact third-party model rights still merit author review.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
