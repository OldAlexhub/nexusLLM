# Routing evaluation · 30 December 2026

## Reproduce locally

From the repository root on Windows with the repository's Node dependencies, disposable PostgreSQL test harness, Edge and the two local GGUFs installed, run these commands sequentially. No production database, paid provider or training job is required.

```powershell
npm.cmd run build
node --import tsx benchmarks/reasoning/audit-lab.mjs
node --import tsx benchmarks/reasoning/route-audit.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/route-live.mjs
node scripts/test-postgres.mjs tests/unit tests/integration/orchestration.browser.test.ts tests/integration/evaluation-routing.browser.test.ts tests/integration/laboratory.browser.test.ts tests/integration/companion.test.ts tests/integration/workspace.browser.test.ts tests/integration/project-chat-layout.browser.test.ts tests/integration/vscode-sidebar.test.ts tests/integration/desktop-download.test.ts
node scripts/test-postgres.mjs tests/integration/project-scope.browser.test.ts
```

The audit and live scripts rewrite their respective JSON receipts. The live script requires `.nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe` or an explicit `NXLLM_LLAMA_SERVER` override. Model filenames are `qwen2.5-0.5b-instruct-q4_k_m.gguf` and `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` under `.nxllm-dev/models`. It imports references into a new disposable database. It records model SHA-256 values. Use a quiet computer and close other model workloads before interpreting latency.

## Routing only

The [239-case fixture](../benchmarks/reasoning/adaptive-cases.txt) covers 35 labels, multilingual requests, mixed requirements, media and synthetic attachment descriptors. SHA-256 of normalized fixture text is `1a19731c8e02dcf2b8e112f60db897bd105fb0bebb486847727ea04509ef2b1c`. [Routing results](../benchmarks/results/phase2-routing.json) include the mismatches. The same in-repository prompts were used during development. These are regression results. They do not establish accuracy on an unseen population.

| Metric | Legacy trigger proxy | Adaptive planner |
| --- | ---: | ---: |
| Top label accepted by reference set | No label interface | 233/239 (97.49%) |
| Multilabel micro F1 | No label interface | 0.9593 |
| Exact requested capability set | 155/239 | 238/239 |
| Missing capabilities | 83/106 | 1/106 |
| Extra capabilities per 239 requests | 8 | 1 |
| Median / p95 planning ms | 0.0012 / 0.0217 | 0.0114 / 0.0490 |
| Disallowed choices surviving policy filter | Unmeasured | 0/201 |

The proxy calls existing arithmetic and web predicates plus a representative spreadsheet branch. It omits project policies, media handling and retrieval. No end-to-end gain should be inferred from that column. Timing includes only JS planning. The adaptive count measures intended capabilities such as memory retrieval or client review. It does not count tool completion. The disallowed count exercises a policy predicate with user exclusions and a restricted project. Separate server tests cover authenticated isolation, publication and blocked execution. The remaining tool mismatch concerns whether cleaning spreadsheet totals needs the science runtime. Secondary annotations are deliberately sparse.

## Live execution

[Raw CPU receipts](../benchmarks/results/phase2-live.json) compare the previous personal chat path with the adaptive path using the same ten requests, fast generation profile, low reasoning effort, six threads and 6,144 MiB configured budget. Each request uses a separate conversation. Both runs start with unloaded model workers. The previous path ran first. Two greeting probes supplement eight constrained prompts. Operating-system cache and sampling were not controlled. This small workload is descriptive.

| Metric | Previous | Adaptive |
| --- | ---: | ---: |
| Completed turns | 10/10 | 10/10 |
| Answer checks passed | 9/10 | 9/10 |
| Total wall time across requests | 27,764 ms | 13,977 ms |
| Mean wall time | 2,776.4 ms | 1,397.7 ms |
| Median wall time | 1,743 ms | 1,165.5 ms |
| Median first visible text | 1,091.5 ms | 1,064 ms |
| Model changes excluding direct skills | 0 | 3 |
| Cold worker load durations | 2,776 ms | 730 and 2,266 ms |
| Maximum planned loaded footprint | 5,347 MiB | 5,353 MiB |
| Largest summed post-turn worker working set | 6,530 MiB | 6,098 MiB |

The wall timer stops before each Windows working-set sample. The latter can count shared mapped pages more than once and misses intra-turn peaks. The sampled worker total can exceed the AI estimate. Plan additional system headroom. The ten checks are simple pattern matches and may accept a verbose or partially wrong response. Both models' routes failed the single-word Arabic translation. There is no measured answer quality advantage.

Three arithmetic requests took 10, 8 and 4 ms on the routed path, compared with 1,869, 5,537 and 1,682 ms previously. PostgreSQL recorded five successful calculator calls including the three linked operations. The strict greeting immediately after a small-model greeting took 6,036 ms versus 1,160 ms with the previous warm model. The switch loaded the 4B worker and did not improve the answer check. Two later warm switches avoided reloading. These numbers support selective deterministic routing and show why a model switch can cost more than it saves.

A separate fault injection rejected the first chat admission. One of one requests completed through a real alternative 4B worker. No natural failure rate can be estimated from that test. The integration suite additionally exercises bounded structured retries, single-candidate pins, missing tools, blocked research, insufficient RAM, cancellation, overflow, protected context, permission isolation, partial-result recovery and unavailable or stale evidence. Stubbed inference tests only establish control flow. GPU offload, optional providers, client packaging and broad external generalization remain outside this measured run.
