# Phase 1.5 preimplementation audit

Frozen before loader changes, starting at 265797b on dev/nvnm-phase-1. The Phase 1 validator checked 106 completed runs and 70 comparisons. research/nvnm/phase15/audit.py re-reduces the compressed observations, separately from the rendered tables. All nine primary cells have five completions. The predecessor architecture, accounting, design, hardware, calibration, reproduction, safety, acceptance and roadmap documents describe the same workstation protocol.

| Model | A | B | C | D | E | F |
|---|---:|---:|---:|---:|---:|---:|
| OLMoE Q4 | unavailable | unavailable | 4.174 | 2.842 | 4.721 | 4.090 |
| Qwen2.5 | 81.335 | 85.393 | inapplicable | 6.746 | 7.242 | 6.846 |

Medians in generated tokens/s, MOHAMEDGAD. Sparse weights were 4,016.619 MiB, 3,720 MiB routed, cap 256 MiB. Dense cap 128 MiB. Both used context 512, batch 32, four threads, greedy eight IDs. No new speed claim follows from these historical results.

NeuralMemoryManager::finish starts copy_ms **after** reader retirement. It covers memcpy into newly committed pages including fault and first-write effects, then VirtualProtect. It excludes commit, decommit, victim selection and most accounting. The 1,523.562 ms median spans prompt and generation. In aligned-reader.cpp the per-request read clock starts at issue and stops at retirement. It spans queue lifetime and work done elsewhere. wait_ms measures residual event wait and completion processing only, median sum 167.490 ms. Adding these timers would double count. The scheduler walks ask callbacks before computing a graph segment, then synchronizes before reporting a requested node. The pinned CPU MUL_MAT_ID kernels assume one fixed expert stride, including the tiled path. A pointer change to just one expert cannot express this layout.

This checkout is on D. The lab inventory resolves the staged model directory on C to physical drive 0, WD SN740 NVMe, 512-byte sectors. Source GGUF data starts at offset 1,782,240, 480 bytes into a sector. The old DLLs, baseline, weights, Phase 1 CLI and published measurements must remain intact. No direct execution context for SERVER-OAH was available.
