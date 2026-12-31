# Quantized low-rank training

[QLoRA](https://arxiv.org/abs/2305.14314) motivates training low-rank parameters through a frozen quantized base. The implemented experimental variant uses signed symmetric groupwise INT4. It omits NF4, double quantization and paged optimizers. Present results as packed INT4 LoRA.

On Qwen2.5 0.5B CUDA the worker packs two values per byte with one scale per 64 weights across 168 decoder linear layers. Forward reconstructs one projection. Backward reconstructs it for input gradients only. Biases, embeddings and output projection retain base precision. Adapters remain FP32. The standard BF16 base must fit during initial loading. The deployment Q4_K_M format has a different quantizer.

Experiment I used 1,272 MiB peak PyTorch reserved VRAM versus B's 2,384 MiB, with 7.16 versus 5.20 seconds in the optimization loop. Both answered 4/16 policy prompts. I lost two previously passing general cases. These measurements do not include all driver allocations or establish universal memory savings.
