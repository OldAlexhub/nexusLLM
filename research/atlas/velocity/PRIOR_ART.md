# Primary literature and contribution boundary

I checked original author records and abstracts on SERVER-OAH. No paper throughput was imported into the machine-specific bounds. The links below identify technical antecedents.

1. [LLM in a flash: Efficient Large Language Model Inference with Limited Memory](https://arxiv.org/abs/2312.11514) by Alizadeh and colleagues. Flash storage scheduling and sparse weight access precede this experiment. My comparisons isolate already routed experts on a Windows SSD.

2. [MoE-Infinity: Efficient MoE Inference on Personal Machines with Sparsity-Aware Expert Cache](https://arxiv.org/abs/2401.14361) by Xue and colleagues. Activation traces guide replacement and speculative expert loading. Here the scheduling input is the current layer’s confirmed set.

3. [FlashMoE: Reducing SSD I/O Bottlenecks via ML-Based Cache Replacement for Mixture-of-Experts Inference on Edge Devices](https://arxiv.org/abs/2601.17063) by Kim and colleagues. Learned SSD replacement for MoE supplies direct prior art. The present policy uses no predicted future experts.

4. [Fast Inference from Transformers via Speculative Decoding](https://arxiv.org/abs/2211.17192) by Leviathan and colleagues. Draft proposals and target verification provide the comparison framework. My pilot uses deterministic suffix matches with no draft network.

5. [EdgeMoE: Empowering Sparse Large Language Models on Mobile Devices](https://arxiv.org/abs/2308.14352) by Yi and colleagues. External expert weights and resident shared weights are established in mobile inference. The host and validation design differ.

6. [FlexGen: High-Throughput Generative Inference of Large Language Models with a Single GPU](https://arxiv.org/abs/2303.06865) by Sheng and colleagues. Out-of-core batching across memory tiers illustrates a throughput objective. My measurements concern one CPU session.

7. [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180) by Kwon and colleagues. Paged KV scheduling improves serving efficiency. The fixed public prefix test reuses exact sequence state in a single worker.

8. [Switch Transformers: Scaling to Trillion Parameter Models with Simple and Efficient Sparsity](https://arxiv.org/abs/2101.03961) by Fedus and colleagues. Sparse expert routing increases total capacity without invoking every parameter for every token. Qwen3 uses eight selected experts at each layer.

9. [GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers](https://arxiv.org/abs/2210.17323) by Frantar and colleagues. Post-training quantization motivates error-aware storage. My block sensitivity probe is much simpler and lacks model-level evaluation.

10. [QLoRA: Efficient Finetuning of Quantized LLMs](https://arxiv.org/abs/2305.14314) by Dettmers and colleagues. Low-bit representations can reduce memory requirements. I perform no training or fine-tuning.

11. [Minimizing Communication in Linear Algebra](https://arxiv.org/abs/0905.2485) by Ballard and colleagues. Communication cost depends on available fast memory. I use trace-constrained data movement instead of a general asymptotic bound.

12. [Efficient Processing of Deep Neural Networks: A Tutorial and Survey](https://arxiv.org/abs/1703.09039) by Sze and colleagues. Weight-stationary dataflow and locality motivate grouping eligible tokens per expert. No hardware redesign is involved.

13. [T-MAC: CPU Renaissance via Table Lookup for Low-Bit LLM Deployment on Edge](https://arxiv.org/abs/2407.00088) by Wei and colleagues. Lookup-based CPU execution shows why packed width alone does not set performance. My unpack timings use NumPy.

14. [Online Least Squares Estimation with Self-Normalized Processes: An Application to Bandit Problems](https://arxiv.org/abs/1102.2670) by Abbasi-Yadkori and colleagues. Adaptive resource selection needs an exploration cost model. The pilot is a two-choice empirical rule without a regret guarantee.

15. [MiniCache: KV Cache Compression in Depth Dimension for Large Language Models](https://arxiv.org/abs/2405.14366) by Liu and colleagues. KV compression and prefix restoration solve different problems. The public prefix remains at native precision.
