# Demand scheduling for CPU inference beyond physical memory

Mohamed Gad, MSDS

Old Alex Hub, LLC   /   Orlando, Florida, USA

## Abstract

I tested whether a 32 GiB Windows desktop could serve a 56.89 GiB sparse model fast enough for conversation. I retained the original routing and BF16 weights. Loading and attachment took less than a quarter of a second in the instrumented replay. Prompt evaluation accounted for nearly all time to the first token.

On two archived questions, grouping expert requests by projection and staging only the selected rows reduced time to first content from 123.81 to 95.34 seconds and from 122.95 to 108.23 seconds. The generated IDs, routes and saved logits agreed with the archived results. The order was fixed and the file cache remained active. These observations justify replication, with no population estimate.

![Abstract](figure02.png)

The highest observed post-first average was 0.307 content tokens/s on a 64-token answer. That request averaged 0.193 tokens/s including prompt work. On a fitting model, conventional execution remained faster. I recommend keeping current Studio behavior and using the new diagnostics offline.

## System and protocol

SERVER-OAH is a Dell OptiPlex 3000 running Windows 11 Pro on an Intel Core i5-12500 and a Samsung 860 QVO SSD. I used two 16 GiB DIMMs for the denominator. The operating system exposed 34,033,348,608 bytes. The 30,532,122,624-parameter Qwen3 mixture has 61,089,832,960 tensor bytes, or 1.777948 times installed memory. Both original shards passed SHA-256 verification in a combined 272.77 seconds.

![System and protocol](figure04.png)

I used CPU execution only, a 512-token context, a single sequence, greedy sampling and four inference threads unless varying thread count. The base experiment uses 32-token batches and 1280 MiB for slot views. No cache flush or prior answer was used. Other server processes remained active. The new worker excludes the redundant final traversal at a token cap.

An exclusive campaign lock, a separate supervisor and a 30-second oversized admission screen protected shared resources. Limits were 1020 GiB of device reads, 156 GiB of writes, a minimum 96 GiB of free storage, a 20 percent physical reserve with a 6 GiB floor, and 89 percent of commit. The rolling traffic guard was 400 MB/s for 30 seconds. The process retained the prior four-thread ceiling.

## Three tracks

Track A keeps original BF16. Track B covers fitting Q4 and projection compression. Track C requires both greater parameter count and verified above-memory execution. Results do not transfer automatically between tracks.

## Diagnosing the first token

The earlier age result of 122.95 seconds measured first selection. I reprofiled its companion arithmetic case. The 20 input tokens generated 7,528 recorded assignments across 48 layers, with eight experts per evaluated position and only the last position in the final layer. Layer-wise deduplication reduced this to 2,670 layer-expert pairs or 25.20 GB of logical expert rows.

![Diagnosing the first token](figure01.png)

The replay took 122.12 seconds to first content, of which 121.92 seconds belonged to prompt evaluation. Expert matrix intervals accounted for 108.60 seconds. They include execution, synchronization and page faults. The 30.01 GB of whole-drive reads include unrelated work. The first sample and content marker differ by less than one millisecond in this run.

## Clock boundaries

The native startup clock starts before model initialization, after argument parsing. Request computation begins after context creation. A separate external clock covers child launch through exit. The two-lane instrument records frame receipt and content notifications in the parent. No UI round trip was measured. I use successive non-stop content timestamps for generation and the full request window for user-visible throughput. Detailed segment and per-expert tables accompany the study.

## Storage and arithmetic bounds

Unbuffered reads at queue depth one reached 465.47 MB/s sequentially and 12.18 MB/s at random 4 KiB offsets during active calls. A reversible 12-expert layout test reduced calls from 36 to 12 and active service from 0.263 to 0.221 seconds. All reconstructed slices matched their checksums. The position, call size and order changed. I did not repack the full model.

![Storage and arithmetic bounds](figure09.png)

For uncached bytes U at bandwidth B and work F at rate C, perfect overlap would still require at least max(U/B, F/C) under fixed rates [11]. At a sustained 400 MB/s, the observed expert payload alone represents 63 seconds if uncached. A single full routed decode step references 3.624 GB. To average one token per second, at least 89 percent of that traffic must be avoided before allowing for other reads.

An offline farthest-next-use simulation on the two-pass sum trace needed 2.822 GB on the second pass at 139 slots and 0.491 GB at 512. These are logical misses, with future route knowledge and no OS cache. A four-thread FP32 matrix proxy reached 22.25 GFLOP/s for a single row. Clock and cache effects preclude treating a proxy as a guaranteed BF16 rate.

## Scheduling confirmed demand

I kept the causal order of layers. At each top-k callback the worker protects live rows, deduplicates IDs and prepares the three projections for all eligible tokens. The single-lane policy visits projections in the outer loop and file offsets in the inner loop. It offers only those mapped ranges to Windows, pacing requested bytes at 310 MB/s. The two-lane variant joins groups of up to twelve views at 305 MB/s during prompt evaluation. Single-token decode uses ordinary mapped access in that variant.

![Scheduling confirmed demand](figure10.png)

The single-lane sum finished in 109.26 seconds. The two-lane sum took 114.51 seconds and 103.16 seconds to first native content. Its parent observed first content after 104.35 seconds. The second lane did not improve on the single-lane observation. The age request completed in 122.11 seconds with the single lane. Different cache histories and concurrent work prevent assigning the entire difference to scheduling.

## Persistent public state

On a different question with a fixed public header, restoring 32 tokens cost 1.334 ms. First content took 113.21 seconds versus 274.70 fresh. Construction had cost 145.45 seconds. All 18,824 reconstructed expert selections and the complete logit digest agreed. The routing probabilities were unavailable. Same-worker warmth also changed.

## Generation and reliability

The fresh progressive worker used a public even-number list and a new context on each request. Its caps of 8, 16 and 32 produced post-first rates of 0.107, 0.147 and 0.223 tokens per second. The separate 64-first session produced 64 content tokens on its first request, with 125.91 seconds from launch to first content, 330.95 seconds to frame completion and 0.307 content tokens per second after the first.

![Generation and reliability](figure03.png)

The latest continuous worker recorded 5 complete requests and 96 content tokens over 1016.91 s (16.95 min). The session passed 15 minutes. Its average rate was 0.208 after first tokens and 0.094 across the whole session. None of these runs establishes hour-long operation.

## Interruption and recovery

The first saturation worker stopped on signal-lock contention at 669.55 seconds. The publisher now prepares its temporary payload before taking the mutex. The 500 ms lock deadline and three-second freshness rule are unchanged. A separate worker completed 56 tokens over 674.61 seconds, stopping before the next projected frame exceeded its allowance.

## Physical traffic per answer

![Physical traffic per answer](figure05.png)

The latest worker observed 204.27 GB of whole-drive reads, or 2.128 GB per useful token including prompts. The peak process working set was 3.66 GiB. Shared cache pages prevent assigning the full device total to that process.

## Correctness boundary

I compared the selected BF16 row against an independent scalar dot product for one output element per expert projection operation. All 288 samples passed the declared tolerance of 0.00002 times the absolute product sum plus 0.00001. The maximum residual used 2.29 percent of that allowance. The scalar evaluator rounds activations to BF16 and accumulates products in double precision.

These checks share the address table and router inputs. They cannot certify full attention, every route probability, intermediate state or final output independently. Full conventional BF16 loading would exceed the admission envelope. Output digests establish agreement with the historical implementation family. The independently executed stock comparison uses a smaller model.

## Matched CPU control

On OLMoE, disabling the llamafile matrix path altered Arabic tokens and routes. With matching arithmetic the address-bound and conventional paths agreed on every saved logit, route and token in ten randomized blocks over five fixtures. The enabled build also reproduced the control prompt. Four threads gave the shortest total time across five requests. Two had a slightly higher post-first rate.

![Matched CPU control](figure06.png)

Stock elapsed time averaged 1.740 seconds versus 3.873 seconds for binding. The mean difference was 2.133 seconds. Grouping twice-repeated tasks into five units yields a conditional Student 95 percent interval of 1.322 to 2.944 seconds and a two-sided exact sign randomization probability of 0.0625. The exact test has only 32 sign patterns. Its smallest possible two-sided value exceeds 0.05.

## Prediction and verification

Greedy suffix lookup [4] accepted eight of 18 proposals on a copy task. Time increased from 3.418 to 3.599 seconds. Saved logits agreed. A list produced no proposals. No oversized gain was established.

The bounded online thread rule [14] took 29.00 versus 52.90 seconds frozen. The first frozen process incurred 3.96 GB of reads. The remaining six pairs took 25.56 versus 22.34 seconds, reversing the ordering. No adaptation benefit is established.

## Track B  /  mixed representation

I sampled 18 projections in layers 0, 23 and 47. For each 64-value block I stored a half-precision scale and packed symmetric integer levels. The selection criterion was relative output error at most 2.5 percent on eight independent Gaussian calibration vectors. A further eight vectors were held out. This limited probe extends the storage comparison, using simpler methods than calibrated full-model quantization [9].

![Track B  /  mixed representation](figure08.png)

Nine projections selected six bits and nine selected eight. Storage fell from 56.62 to 25.66 MB. Held-out error averaged 1.545 percent, with one maximum of 2.506 percent. The mixed selection missed its worst-case target. Reconstructing the sampled blocks in Python took 0.319 seconds. The comparison measures reconstruction on this host. It cannot estimate a deployed low-bit kernel [13].

## Eligibility

I did not substitute this representation in the BF16 model. Accuracy, model-level memory and perplexity for a full mixed model remain unknown. The separately available 18.55 GB Q4 model fits in installed memory.

## Reasoning assessment

On 13 frozen short tasks, Qwen3 Q4 matched seven and OLMoE matched none. Three and nine responses respectively reached the 48-token cap. Each model supplied two additional completed answers containing the right result in the wrong format. None earned exact credit. These are distinct fitting models with different tokenizers.

![Reasoning assessment](figure07.png)

The essay requested 70 to 100 words. Q4 stopped at 92 words and covered density and insulation, with an imprecise description of freezing. OLMoE was cut off at 171 words. I kept this manual assessment separate from short-answer scoring. Neither test measures the quality of the oversized model.

## Track C  /  more parameters

I verified bounded GGUF header ranges for public 80B, 117B and 235B candidates. The current binding adapter excludes the Qwen3-Next and GPT-OSS architectures. The 235B Qwen3 layout has matching projection names, with approximately 142.15 GB of tensor spans for Q4 and 88.01 GB for the lower-bit candidate. Either acquisition would compete with the reserved trials and validation budget. No larger model was run. The evidence supports no claim that extra parameters improve reasoning.

## Related work and limits

Flash-backed inference [1], trace-driven loading [2], learned SSD replacement [3], speculative decoding [4], mobile expert storage [5] and offload batching [6] predate this work. I use exact current-layer demand and a controlled CPU replay. Paged KV management [7] and sparse routing [8] address distinct components. Weight-stationary dataflow [12] motivates evaluating all eligible rows before eviction.

Single-host scheduling noise, repeated tasks, changing cache state and mixed device traffic limit generalization. The fitting CPU comparisons cannot settle oversized stock performance. The monitor cannot partition all kernel time, identify per-process SSD bandwidth or establish thermal safety. I make no new-algorithm claim.

## Practical decision

Keep stock Studio behavior. The offline stream adapter separates event arrival from native content timing and leaves unverified model quality visible. For research, test bounded demand on longer held-out prompts, add an independent layer evaluator and replicate the comparison across cache states. The paper needs replication and author review before submission.

## Reproducibility

The evidence package includes the source, model manifests, admission policy, raw measurement receipts, per-layer and per-expert evidence, and analysis scripts. See REPRODUCIBILITY.md. No model weights or service data are distributed. The local research patch is based on NexusLLM ff6d472.

During preparation OpenAI Codex also assisted in drafting, analysis, visualization and document checks. The author should verify all claims and check the target venue for any additional disclosure requirements.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.

## References

[1] Alizadeh et al. LLM in a flash: Efficient Large Language Model Inference with Limited Memory. arXiv 2312.11514.

[2] Xue et al. MoE-Infinity: Efficient MoE Inference on Personal Machines with Sparsity-Aware Expert Cache. arXiv 2401.14361.

[3] Kim et al. FlashMoE: Reducing SSD I/O Bottlenecks via ML-Based Cache Replacement for Mixture-of-Experts Inference on Edge Devices. arXiv 2601.17063.

[4] Leviathan et al. Fast Inference from Transformers via Speculative Decoding. arXiv 2211.17192.

[5] Yi et al. EdgeMoE: Empowering Sparse Large Language Models on Mobile Devices. arXiv 2308.14352.

[6] Sheng et al. FlexGen: High-Throughput Generative Inference of Large Language Models with a Single GPU. arXiv 2303.06865.

[7] Kwon et al. Efficient Memory Management for Large Language Model Serving with PagedAttention. arXiv 2309.06180.

[8] Fedus et al. Switch Transformers: Scaling to Trillion Parameter Models with Simple and Efficient Sparsity. arXiv 2101.03961.

[9] Frantar et al. GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers. arXiv 2210.17323.

[10] Dettmers et al. QLoRA: Efficient Finetuning of Quantized LLMs. arXiv 2305.14314.

[11] Ballard et al. Minimizing Communication in Linear Algebra. arXiv 0905.2485.

[12] Sze et al. Efficient Processing of Deep Neural Networks: A Tutorial and Survey. arXiv 1703.09039.

[13] Wei et al. T-MAC: CPU Renaissance via Table Lookup for Low-Bit LLM Deployment on Edge. arXiv 2407.00088.

[14] Abbasi-Yadkori et al. Online Least Squares Estimation with Self-Normalized Processes: An Application to Bandit Problems. arXiv 1102.2670.

[15] Liu et al. MiniCache: KV Cache Compression in Depth Dimension for Large Language Models. arXiv 2405.14366.