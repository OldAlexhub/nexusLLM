# Track C  /  larger sparse models

I checked the public repository revisions, declared Apache-2.0 licenses, model totals and GGUF range headers against the target architecture. Each HTTP response was limited to 16 MiB and checked for range, total length, GGUF version and tensor layout. I did not execute repository code. The sizes here use aligned spans up to the next tensor or end of file. They may include alignment padding. None of these candidates is a verified full local weight set. See headers.json and the three repository manifests.

| Candidate | Parameters, billions | Tensor spans, GB | Shared spans, GB | Decision |
|---|---:|---:|---:|---|
| [Qwen3-Next](https://huggingface.co/unsloth/Qwen3-Next-80B-A3B-Instruct-GGUF), Q4 | 79.67 | 48.50 | 1.69 | Hybrid architecture excluded by current binding check |
| [GPT-OSS](https://huggingface.co/unsloth/gpt-oss-120b-GGUF), Q4 | 116.83 | 62.76 | 1.84 | Expert biases and architecture outside adapter validation |
| [Qwen3](https://huggingface.co/unsloth/Qwen3-235B-A22B-GGUF), Q4 | 235.09 | 142.15 | 4.86 | Architecture match, large I/O commitment |
| Same Qwen3, UD-Q2 | 235.09 | 88.01 | 4.95 | Architecture match, different quality and block risks |

The 235B options share the broad qwen3moe layout. This alone does not prove compatibility. The shard hash, slot geometry, active arithmetic and kernel tolerances need validation. A Q4 copy consumes about 132.4 GiB of the 156 GiB total write ceiling. Q2 consumes about 82 GiB. The earlier acquisition gate requires 350 GiB read headroom before staging in addition to preserving the reserved work. The 30-minute BF16 projection reserved 468 GiB of 814.8 remaining before the prefix and quality controls. I prioritized the existing-model study. Neither a tiny preview of a file nor a theoretical footprint establishes that a larger model ran. There is no matched larger-model reasoning score.
