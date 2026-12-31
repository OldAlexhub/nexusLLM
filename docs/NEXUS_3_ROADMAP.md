# NEXUS LLM 3.0 roadmap

This roadmap covers independent execution on one computer at a time. Distributed computing is outside its scope. A phase requires acceptance evidence before sign-off. Later phases are planning entries only.

| Phase | Work | State | Depends on | Outstanding work and required evidence |
| --- | --- | --- | --- | --- |
| 1 | Intelligence Evaluation Laboratory | Implemented locally, sign-off open | Existing registry, Jobs, Studio, PostgreSQL | [Baseline](NEXUS_3_IMPLEMENTATION_STATUS.md) and [acceptance register](PHASE_1_ACCEPTANCE.md). Remaining evidence covers editorial calibration, the second host and a clean single-pass regression run. |
| 2 | Intelligent Model and Tool Routing | Implemented locally, sign-off open | 1 | [Orchestration](INTELLIGENCE_ORCHESTRATION.md), [measurements](ROUTING_EVALUATION.md) and [acceptance](PHASE_2_ACCEPTANCE.md). Validate on independent workloads, GPU hardware and packaged clients before promotion. |
| 3 | Advanced Reasoning and Self-Correction | Implemented locally, sign-off open | 1–2 | [Controller](ADVANCED_REASONING.md), [evaluation](REASONING_PERFORMANCE.md) and [acceptance](PHASE_3_ACCEPTANCE.md). Establish transfer to unfamiliar workloads, validate packaged clients and repeat the private schedule before promotion. |
| 4 | Evolving Long-Term Memory | Implemented locally, sign-off open | 1–3 | [Architecture](MEMORY_ARCHITECTURE.md), [measurements](MEMORY_BENCHMARKS.md) and [acceptance](PHASE_4_ACCEPTANCE.md). Validate independent histories, packaged clients, long-running maintenance and destination hardware. |
| 5 | Autonomous Task Execution | Implemented locally for bounded workloads, sign-off open | 2–4 | [Engine](AUTONOMOUS_EXECUTION.md) and [evidence](PHASE_5_ACCEPTANCE.md). Validate endurance, target hardware, packaged clients and broader assignment coverage before promotion. |
| 6 | Experience Collection and Weakness Discovery | Implemented locally for bounded evidence, sign-off open | 1, 4–5 | [Experience intelligence](EXPERIENCE_INTELLIGENCE.md) and [acceptance](PHASE_6_ACCEPTANCE.md). Require independent calibration, broader privacy and contamination evaluation, target hardware and sustained workload validation before promotion. |
| 7 | Self-Directed Research and Practice | Bounded local implementation, sign-off open | 1–6 | [Academy architecture](AUTONOMOUS_LEARNING.md) and [measurements](PHASE_7_ACCEPTANCE.md). Require independent editorial and linguistic review, broader curricula, live source validation, real delayed retention and target hardware runs before promotion. |
| 8 | Continuous Automated Model Training | Bounded local implementation, sign-off open | 1, 6–7 | [Training Center](CONTINUOUS_TRAINING.md) and [real training evidence](PHASE_8_ACCEPTANCE.md). Pending larger independent trials, second-host validation, broader governance and overnight endurance. No production approval. |
| 9 | Model Competition, Promotion and Rollback | Implemented locally · open gates | 1, 8 | [Competition and governance](MODEL_EVOLUTION.md) and [acceptance](PHASE_9_ACCEPTANCE.md). Genuine adapter rejected. Controlled recovery passed. Validate larger independent panels, destination hardware and sustained monitoring before release. |
| 10 | Continuous Learning Dashboard and Optimization | Not started | 1–9 | Trace a complete approved cycle to its measurements and resource costs. No acceptance evidence. |

Update the state, remaining work and links together when a phase changes. Existing features with related names retain their previous behavior.
