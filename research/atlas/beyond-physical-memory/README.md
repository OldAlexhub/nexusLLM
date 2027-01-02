# Project ATLAS beyond physical memory

Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

Open [the executive report](RESEARCH_REPORT.md) for the full decision, [the paper](ATLAS.pdf) for methods and results or [the local Studio reader](Studio-Review.html) for an offline summary. This folder is isolated from the deployed application.

## How to use the evidence

1. Start with [the frozen protocol](EXPERIMENTAL_DESIGN.md). The separately documented [paced direct](FOLLOWUP.md), [kernel and live prediction](LIVE_DESIGN.md) and [grouping and scoring](BATCH_FOLLOWUP.md) follow-ups are exploratory.
2. Read [the hardware inventory](hardware.json), [model metadata](candidate.json), [trial table](metrics.csv), [paired comparisons](statistics.csv), [corrected kernel comparisons](kernel-comparison.csv) and [live prediction data](live.csv). Rates use decimal GB and binary MiB and GiB as labeled.
3. Refer to [reproduction](REPRODUCIBILITY.md) for native build dependencies, [limitations](LIMITATIONS.md) for what cannot be inferred and [the integration decision](STUDIO_INTEGRATION.md) for application scope. The source-only branch intentionally excludes process receipts and machine-specific watchdog state. Use the separate research archive for the raw JSON linked from the report. The original local checkout retains full path-bearing incident records.

The offline page is static. No model, executable, live service configuration or external compute is bundled. A current SERVER-OAH safety inventory, existing pinned local lab and the original budget are prerequisites for any new inference. Never run an archived watchdog ledger as a new budget.
