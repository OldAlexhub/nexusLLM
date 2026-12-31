# Low-rank adaptation

Following [LoRA](https://arxiv.org/abs/2106.09685), the worker freezes foundation parameters and trains a low-rank residual on attention queries and values. A is Kaiming initialized and B starts at zero. The residual scale is alpha divided by rank. Only the explicitly selected query and value projections receive FP32 optimizer parameters. The pinned architecture determines tensor dimensions. Rank is 1–16, alpha 1–128 and dropout 0–0.5. Defaults are rank four, twice-rank alpha, both projections and zero dropout.

For the small base this trains 270,336 parameters out of 494,032,768 frozen base parameters. The worker compares the exact set of trainable parameters with the optimizer inventory, fingerprints both endpoints, hashes frozen weights before and after and rejects a zero or non-finite update. See [evidence](PHASE_8_ACCEPTANCE.md).

The original safetensors and adapter configuration are retained alongside the converted GGUF. No foundation merge is performed. A changed adapter proves parameter learning only. Use the separate answer tests to judge behavior.
