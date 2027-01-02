# Physical Memory Barrier

Two 16 GiB modules establish the denominator of 34,359,738,368 bytes. Windows exposes 34,033,348,608 bytes. The available subset changes with concurrent Nexus service use. A smaller application cache does not establish a capacity gain.

The two Qwen3 30B A3B BF16 shard headers declare 579 tensors, including three expert projections at each of 48 layers. Eight of 128 experts activate per token per layer. The files total 61,095,803,424 bytes. Tensor payload is 61,089,832,960 bytes (1.778 times installed RAM), including 3,107,774,464 shared bytes. The 512 MiB pool plus 1,536 MiB allowance raises the incremental admission requirement to 5,255,258,112 bytes. File identity and full weight verification are separate from header parsing.

The Q8 file is only 32,483,932,736 bytes. Even before removing its header it misses the threshold. Q4 has 18,550,716,416 tensor bytes (0.540 times installed), above available RAM in some windows. OLMoE has 4,211,730,432 tensor bytes (0.123 times installed).

The 30.53 billion parameter BF16 model ran above physical memory on CPU. It returned 4 for a sum and Sam for a three-person age ordering. Both answers matched across mapped and paced direct access, including all prompt IDs, generated IDs, recorded routes and serialized logits. Both paths share the same CPU backend. There is no independent full-model BF16 reference.

The first gate saw 11,604,881,408 available bytes against 12,061,927,833 required. It refused admission by 457,046,425 bytes. Normal recovery allowed staging. Both shards were verified against the pinned SHA-256 values. Routing visited 48 layers and the backend recorded 65,808 and 101,580 visits per path on the sum and logic tasks respectively. This is sparse access, not a claim that every weight was read.

The first unpaced direct trial was stopped by the 400 MB/s rolling 30-second threshold after about 29 seconds of worker time. The window began before launch. For the two later direct trials a separate native build paced payload issue at 235 MB/s. Neither reached the 780-second timeout. The two rate regimes are not interchangeable.

BF16-0L took 147.49 s, with 30.6594 GB of drive reads, 0.23 decode tokens/s and 2998 MiB peak working set.

BF16-0M took 266.34 s, with 53.1983 GB of drive reads, 0.11 decode tokens/s and 3008 MiB peak working set.

BF16-1L took 180.18 s, with 35.6202 GB of drive reads, 0.27 decode tokens/s and 2998 MiB peak working set.

BF16-1M took 403.31 s, with 79.8621 GB of drive reads, 0.11 decode tokens/s and 3007 MiB peak working set.

Every answer contained one content token and one end token. Native decode timing includes both selections and omits prefill. First-token times spanned 137.9 to 385.1 seconds. End-to-end useful speed is one answer divided by wall time. No hour-long oversized run was attempted.

Prompt 0 at batch 32 took 134.04 s versus 147.49 s at batch 4. Drive reads were 29.779 versus 30.659 GB. Requested expert payload was 28.821 versus 51.754 GB. IDs matched and logits matched.

Prompt 1 at batch 32 took 134.18 s versus 180.18 s at batch 4. Drive reads were 30.856 versus 35.620 GB. Requested expert payload was 32.077 versus 79.886 GB. IDs matched and logits matched.

The wider run also increased pool capacity to 1280 MiB so all experts could fit within one layer. This was one later observation per prompt under uncontrolled file cache state. It cannot isolate a batch effect.
