# Third-party model inputs

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

The [initial inventory](../results/MOHAMEDGAD/models.json) contains exact filenames, file SHA-256, quantization byte counts and tensor payloads. Match artifacts by digest. Filenames alone do not establish the distributor or revision. All tested files already existed locally. No model, prompt history, account secret or serialized user state accompanies the archive.

Original families are [OLMoE Instruct](https://huggingface.co/allenai/OLMoE-1B-7B-0924-Instruct), [Qwen2.5 Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct), [Qwen3 MoE](https://huggingface.co/Qwen/Qwen3-30B-A3B) and [Qwen3 4B](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507). These family links do not certify the origin of the local GGUF conversions. Obtain and review the exact distributor's model terms independently before any redistribution. Keep model files in the ignored model directory or the private lab's models folder. The separate descriptor-qmoe-ssd.json and capacity receipts cover the verified copy. The initial inventory records the original USB location.

## Candidate for a genuine above-RAM test

The [two BF16 shards from Unsloth](https://huggingface.co/unsloth/Qwen3-30B-A3B-GGUF/tree/d5b1d57bd0b504ac62ae6c725904e96ef228dc74/BF16) use the same model family. The [publisher metadata](https://huggingface.co/api/models/unsloth/Qwen3-30B-A3B-GGUF/tree/d5b1d57bd0b504ac62ae6c725904e96ef228dc74/BF16) supplied the following file lengths and LFS object digests. The card lists Apache-2.0. Recheck both the model and conversion terms before acquisition.

|File in BF16|Bytes|Expected SHA-256|
|---|---:|---|
|Qwen3-30B-A3B-BF16-00001-of-00002.gguf|49,693,950,144|db696cd9c03d8ac8714a8222ea193ba978a0eb83737e73a182fd3eac2f9fb6a1|
|Qwen3-30B-A3B-BF16-00002-of-00002.gguf|11,401,853,280|fc9e03dd44d72ffa49d7c3ded18388c0581c2d27e37771a52d4fa66eeb3d569f|

The combined 61,095,803,424 file bytes are about 56.90 GiB. This is an informative 48+ GiB candidate for a validated router family, without a global minimality claim. A Q8 copy of 30.53B scalars at 1.0625 bytes each would be only about 30.2 GiB before mixed types. Inspect actual descriptors before counting any configuration. Larger sparse architectures may require incompatible routers. BF16 primarily tests capacity at fixed parameter count.

Acquisition is blocked by missing files and a separate storage decision. The approved 28 GiB experiment cannot contain these shards. Retaining all present files plus both shards needs roughly 80 GiB of allocated storage before scratch space and the separate 32 GiB free floor. Budget another full copy if the download method duplicates local data. No acquisition or quota expansion was performed for BF16.

Before execution, verify the full SHA-256 list in shard order with models.describe, check aggregate metadata and unique ranges and test the CPU kernel on BF16 rows. Extend pinned discovery and the launcher to the first shard, recompute nonexpert, KV, scratch and slot requirements from the descriptors and recalculate the maximum simultaneous expert set. Confirm the loader and plugin resolve every shard under cancellation. Use a separate stock reference with sufficient headroom. Only an actual run with distinct payload above 34,359,738,368 bytes, valid output and preserved system margins can qualify.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
