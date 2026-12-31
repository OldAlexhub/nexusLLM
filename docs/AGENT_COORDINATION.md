# Coordinating capabilities

Each node has an objective, input, dependencies, role, tool, environment, timeout, attempts, expected result, check and fingerprint. The coordinator validates a directed acyclic graph with at most 32 nodes. Resource admission reserves a project and a bounded group of independent inputs. Concurrent readers commit as one fenced batch with distinct results. Model work is serialized within the assignment engine.

| Role | Actual execution |
| --- | --- |
| Coordinator | Classify, derive requirements, order steps and collect blockers. An optional installed model selects the report order and drafts a qualitative suggestion. |
| Research | Search selected knowledge bases. Send a reviewed query to the configured provider, retain dated page excerpts, deduplicate URLs and flag conflicting or weak evidence. |
| Engineering | Inspect an owned saved revision, run failing QuickJS tests, propose a bounded change in memory, rerun unchanged tests and export review files. |
| Data science | Inspect CSV, TSV or XLSX, profile missing values and duplicates, compute metrics and supported statistical analyses. Optional Python or R runs in the existing isolated runtime. Approved parameterless database lookups retain row data. |
| Document intelligence | Use extracted attachment text or local OCR, reconcile signed rates, identify conflicting schedules and cite source lines. |
| Writing | Assemble verified outputs with scoped format preferences and distinguish proposed actions from observed results. |
| Verification | Compare numerical parsers, check inverse calculations, test assertions, source hashes, citations and artifact contents. |
| Memory | Apply authorized preferences without embedding unrelated private text in generated reports. |
| Quality assurance | Recheck stored file hashes and graph coverage before completion. |
| Resource coordinator | Enforce reservations and limits, release workers during waits and prioritize interactive model work. |

## Supported input contracts

- Transit analysis expects provider, period, scheduled_hours, actual_hours, completed_trips, on_time_pct, revenue, complaints and vehicle_availability_pct. Use one row per provider and ISO period. Four derived columns show delivery percentage, trips per actual hour, revenue per actual hour and complaints per thousand trips. Associations do not establish causes.
- A rate line looks like `Contract A 2026-01-01 $12.50 25`. Use `Amendment` for a signed revision and `Rate` for a rate sheet. Latest signed date determines applicable cost. Equal-date conflicts require review. This grammar does not interpret arbitrary legal language.
- Select `repository` and `projectId` with one or more `entries` using `nexus:test`. Automatic operator repair covers named binary arithmetic functions. With `model` enabled a single bounded JS/TS implementation can receive a local proposal, subject to syntax and sandbox checks. External repository operations remain in the existing reviewed coding workflow. Included tests cannot prove general program correctness.
- Choose `language` as `python` or `r` for a separate reproducible dataset inspection. `ocr` requires installed local assets. OCR is flagged for visual review. A published specialist can supply a constrained suggestion. Web and knowledge excerpts remain untrusted evidence.
