# Experimental lazy expert startup

This is a separate research build, not the production inference runtime or evidence of larger-than-RAM execution.

The pinned llama.cpp loader applies lazy mapping only to tensors declared with `TENSOR_READ_LAZY`. In revision `171527522610996f5f0acf12334e185156ca8f44`, OLMoE and Qwen3-MoE declare their three expert matrices with flags `0`. Setting `LLAMA_LAZY_MODE_ON` in the existing streaming tool therefore does not exclude those expert ranges from initial prefetch.

The opt-in `NXLLM_STREAM_LAZY_EXPERTS` CMake configuration generates copies of just those two architecture files. It adds the upstream lazy-read marker to the gate, up and down expert matrices. Exact source SHA-256 checks and a three-substitution check per architecture fence this transformation. The upstream checkout is unchanged; default builds remain unchanged. Dense/attention weights still use the ordinary loader, and the native full-model startup preflight and 4 GiB reserve remain enforced.

Use a separate build directory:

```powershell
scripts/engine/build-lazy-stream.cmd .nxllm-dev/src/llama.cpp C:/Users/moham/NexusLLM-research/build/engine-lazy-experts
```

The script refuses an existing build directory that was not configured for the experiment. It verifies the original upstream checkout and builds the streaming tool and storage fixture tests with the same CPU dispatch/compiler settings as the baseline. It does not replace Studio's pinned runtime.

The correctness harness accepts separate binary directories, so the reference executable and its DLLs can remain unmodified:

```powershell
node benchmarks/stream/validate.mjs --bin C:/Users/moham/NexusLLM-research/build/engine-lazy-experts/bin --baseline-bin .nxllm-dev/build/engine-msvc/bin --model C:/Users/moham/NexusLLM-research/models/olmoe-1b-7b-0924-instruct-q4_k_m.gguf --compare-async --io-depth 2 --read-order file --adaptive-reserve-mib 4096
```

`expert_lazy_startup_enabled` records the build configuration. It is not a measured memory reduction. `startup_prefetch_disabled` remains false because ordinary dense-weight prefetch still occurs. Hashes of both binary directories are recorded independently when resource preflight permits the run.

Acceptance requires actual startup peak working set/private memory, storage reads, unchanged token/logit comparisons and safe complete inference against the unmodified baseline. The original startup guard must not be reduced merely because the flag builds. A future total-memory controller must separately account for dense weights, KV, compute buffers, expert-cache commitment, I/O staging, mapped-page residency and the OS reserve before physically constrained trials can be accepted.

The November 29 separate MSVC build completed. Its native storage fixture passed all 16 LRU/LFU, expert/file order and depth 0/1/2/4 combinations, plus 40 cancellation/EOF/reuse cycles and tensor restoration. [Source/binary hashes and exact fixture output](../../benchmarks/results/2026-11-29-lazy-expert-build.json). These fixtures do not load OLMoE or Qwen3-MoE and therefore do not establish model-level startup savings.

## Smaller research input

The official OLMoE Q2_K file from the same pinned AllenAI repository is a separate 2,562,763,232-byte input. [URL, license, revision and SHA-256](../../benchmarks/stream/olmoe-q2.json), [completed NVMe download and checksum verification](../../benchmarks/results/2026-11-29-olmoe-q2-download.json). Its stronger quantization can change answer quality; it neither replaces the existing Q4_K_M file nor establishes equivalent intelligence. Native comparisons must use this identical Q2 file on both sides.

The existing preflight calculation is unchanged: full model file, explicit cache, 1.5 GiB overhead and 4 GiB reserve. A 512 MiB cache therefore needs about 8.39 GiB available for this smaller input. This permits a separate experiment when the Q4 input's approximately 9.92 GiB requirement does not fit; it does not demonstrate operation beyond physical RAM.

```powershell
node benchmarks/stream/validate.mjs --bin C:/Users/moham/NexusLLM-research/build/engine-lazy-experts/bin --baseline-bin .nxllm-dev/build/engine-msvc/bin --model C:/Users/moham/NexusLLM-research/models/olmoe-1b-7b-0924-instruct-q2_k.gguf --model-sha256 30a594dcb82aedfa10af714cdd218717dc00de71b980e7bf35d18055f82ea525 --compare-async --io-depth 2 --read-order file --adaptive-reserve-mib 4096
```


The harness accepts `--ready-wait-seconds 60` for a bounded wait before each phase when the shared workstation is temporarily busy. Every attempted preflight is retained, and the run starts only after the original CPU, memory and disk guards pass. The default remains zero wait; neither the 20% starting CPU threshold nor the memory reserves are relaxed. Checks stop after the specified window, and the existing in-process memory watchdog and eight-minute deadline still apply. A quiet starting snapshot does not guarantee an isolated run.


## Actual follow-up

The [E4-4 native NVMe study](../BENCHMARKS.md#e4-4-actual-nvme-expert-inference-29-november-2026) now records 19 complete eight-token streaming comparisons with byte-identical logits/tokens. Q2 ran three repetitions per configuration at 256/512 MiB; Q4 completed two synchronous/asynchronous pairs before its native RAM guard refused the next trial. Lower process working set came with higher private commitment and slower inference than upstream. Full machine memory, dynamic pressure, larger-than-physical-RAM execution and a strong upstream sweep remain unverified.
