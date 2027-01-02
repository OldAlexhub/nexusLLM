# Project ATLAS • Workstation closeout

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

**Date** 1 January 2027  
**Base** 36bb132b48e4ffd6c9fdfd2d4518a02c8b4afe17 · dev/nvnm-phase-15

## Milestone

The local investigation is closed at the limits of the evidence. The paper and reproducible package are ready for independent human review. No push, publication, submission or production deployment took place. No active optimization or unattended test remains.

## Completed work

- The two historical validators passed. The private dynamic plugin and worker ran OLMoE and Qwen3 MoE on MOHAMEDGAD. There were 117 complete inference-worker records, ten physical I/O replay observations, 396 simulated cache cells, a chat fixture and disposable validation tests.
- OLMoE direct decay cut aligned decode demand by 18.45% and 11.94%. All 30 streams matched historical endpoints. Qwen3 returned matching streams across both paths at 256, 512 and 1,024 MiB. The 17.28 GiB tensor payload remained below installed RAM.
- Three complete prefix configurations saved 76–98% of median prompt CPU. Qwen3 scored 9/12 overall and 8/12 in the worker budget. Qwen2.5 scored 4/12 and OLMoE scored 0/12.
- Both 13-page manuscripts were rendered. The offline archive reproduced the derived paired CSV, cache CSV, summary JSON and both LaTeX sources without access to model weights. The R and Python estimates agreed. See ACCEPTANCE.md for all 24 determinations.

## Unresolved work

The predictors failed the waste bound. The new full upstream OLMoE comparison could not meet the memory threshold. A partial 8,192-context group is excluded. A second 15-minute profile ended after 489.062 s with 5 completed dense probes and 19 busy intervals. Longer profiles, larger contexts, live speculative reads, selective KV paging, production stability and an actual SERVER-OAH run remain unverified. No available model exceeded physical RAM.

## Next operations and decisions

Run python -B research/atlas/analysis/audit_release.py at the repository root for offline verification. The next live control, when there is adequate headroom, is powershell.exe -NoProfile -File research/atlas/run-atlas.ps1 -Operation Optimize -ExpectedHost MOHAMEDGAD -StorageMiB 28672. The verified workstation SSD copy remains staged under the private lab. The 28 GiB allowance applied only to the local experiment. It was never set as a system default. Future live commands using that workspace need the explicit allowance while the copy remains.

The server needs a separate actual execution context. Above-RAM acquisition would need owner authorization for new files and sufficient storage. No additional decision is required for offline review. The author should review supplementary/READINESS.md before any external use.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
