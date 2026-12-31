# Compatibility and setup

| Original training assets | CPU | Native CUDA | Current evidence |
| --- | --- | --- | --- |
| Qwen2.5 0.5B Instruct | FP32, 4096 MiB | BF16, 2560 MiB host minimum for research, 4096 MiB VRAM minimum | Real CPU, CUDA, DPO and packed INT4 runs. Use extra host headroom for replay. |
| Qwen2.5 1.5B Instruct | FP32, 8192 MiB | BF16, 6144 MiB host | Manifest support only here. Original weights absent. |
| Qwen3 4B Instruct 2507 | Disabled | BF16, 6144 MiB host and 10240 MiB VRAM | Local assets and prior retention evidence. No new Phase 8 training on this base. |
| Standalone GGUF or other architecture | No | No | Inference weights alone cannot be optimized by this worker. |

Allow 1536 MiB additional system RAM and 2048 MiB additional VRAM. The CUDA path requires PyTorch CUDA availability and BF16 support. Budgets are limits. A long sequence, a large batch or preference reference passes can exceed them. Try the smaller model, batch size one or shorter approved examples. Installation indicators check lock records, expected file sizes and presence. Execution hashes the individual files. Metadata previews show model family, attention dimensions, vocabulary, template availability, tokenizer identity and revision.

## Native Windows

The measured host was Windows x64, Intel Core Ultra 9 285, about 34 GB physical RAM, GeForce RTX 5080 with 16,303 MiB, driver 617.24. Python 3.12.10 ran isolated PyTorch 2.14.0+cpu and 2.14.0+cu130 with Transformers 5.24.1. Dependency manifests and per-wheel hashes are in `workers/training`. PEFT, TRL, bitsandbytes and torchao were absent. The existing PyTorch adapter and converter avoid a second package ecosystem. The worker uses Transformers local loading, Accelerate where required, safetensors, psutil and gguf.

Use the repository's normal Windows setup, import the matching catalog GGUF, and use the existing Training Center installation buttons for the desired pinned runtime and training base. No system CUDA or Python changes are required by this change. Check `nvidia-smi` and verify the runtime check in Studio before scheduling. See [commands](TRAINING_EXPERIMENTS.md). WSL2 has no supported installer in this branch. Run the native Windows installer from Windows. Second-host and multi-GPU execution were not tested.
