# Loading trained adapters

The worker retains FP32 low-rank tensors in `adapter_model.safetensors` with `adapter_config.json`. It also emits a GGUF LoRA with the matching Qwen architecture, alpha and per-layer attention query/value tensors. The original full-precision training checkpoint remains separate from the catalog Q4_K_M used for serving. These two numerical representations can behave differently. Tokenizer and chat template are pinned to the training revision. Manual cross-conversion from arbitrary GGUF files is unsupported.

The application checks that the deployment still matches the recorded digest, the private adapter is owned and current, and the artifact checksum matches. The model pool key includes tenant, base, run and adapter SHA. The normal production lookup accepts approved artifacts only. Research evaluation uses the dedicated owner-scoped evaluation path.

Run [experiments.mjs](../benchmarks/training/experiments.mjs) to observe training finish, unload previous workers and launch fresh CPU llama.cpp inference through `ctx.chat.prepare` with an adapter-evaluation identity. The comparison uses a fixed prompt, deterministic decoding and no retrieval or personal memory. Inspect the recorded answer, latency and exact scoring rule. In Studio use the existing evaluation workflow or the automatic comparison in Candidates. A successful forward pass means the artifact can be used. It does not establish a quality gain.

If loading fails, check the correct revision and catalog ID, local file checksums, remaining RAM, archive and withdrawal state, and CPU server availability. Never bypass the model key or reassign an adapter to another foundation.
