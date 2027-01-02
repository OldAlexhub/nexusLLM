# CPU execution and fidelity

The runtime reported AVX2 and AVX-VNNI and the NumPy probe confirmed FMA3. The i5-12500 supports six physical cores with twelve logical processors. The inherited native launcher enforces a maximum of four inference threads. I did not raise that ceiling, bind processes to physical cores or retry six, eight or twelve threads. I preserved the CPU-only GGML plugin, its compiled SIMD dispatch, contiguous strides and library blocking. No custom arithmetic kernel, fusion or unsupported instruction was introduced. See native/session.cpp, build.json, compute.py and cpu4.json.

| Requested threads | Prompt sum s | Five-request wall s | Post-first content per s | Sampled cores |
|---|---:|---:|---:|---:|
| 1 | 10.462 | 20.306 | 5.59 | 0.93 |
| 2 | 7.048 | 13.956 | 8.01 | 1.91 |
| 4 | 5.497 | 12.690 | 7.81 | 3.43 |

The OLMoE session runs used identical five-question order and fresh context per request. All five digests agree across the three settings. Prompt throughput favored four threads. The two-thread decode point estimate slightly exceeded four. One sequence per arm cannot justify switching pools on every token. The controller pilot therefore chooses one thread count for both phases. No timing claim extends to BF16. See requests.csv and runs.csv.

A matched-kernel rerun reproduced the earlier control at batch eight. With GGML_LLAMAFILE disabled both the ordinary CPU path and address-table hook changed Arabic routing, tokens and numerical results. The control item retained its tokens despite route and logit differences. The enabled bound path matched the stock route, IDs and complete digest on both. The earlier per-value diagnostics in ../beyond-physical-memory/kernel-comparison.csv remain the quantitative source for error magnitudes. These settings are model- and backend-specific.
