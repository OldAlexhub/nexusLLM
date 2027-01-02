# Scope of the evidence

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

The archive permits a trace-level test of whether a cache implementation explains a measured failure. Reconstruct layer-local sets from ordered router IDs, protect hits, age counters at layer zero, and evict in ascending frequency then age. Compare reconstructed counts to every original row before studying alternatives. Unlike a generic explanation based on model size, this identifies the actual candidate sets and request distances. A reuse-distance argument alone cannot rule out hits under a frequency policy.

## Prior work checked

- Xue et al., [MoE-Infinity](https://arxiv.org/abs/2401.14361), use request-level expert traces to guide caching and prefetch between host memory and accelerators.
- Kim et al., [FlashMoE](https://arxiv.org/abs/2601.17063), already investigate learning a combination of recency and frequency for SSD-backed expert caching. Learning this combination cannot support a novelty claim here.
- Liang et al., [SSD-LLaMA](https://arxiv.org/abs/2609.18110), describe SSD delivery and dynamic retention in a three-tier hybrid system while executing selected experts.
- Kyung et al., [SSD Offloading for LLM Mixture-of-Experts Weights Considered Harmful in Energy Efficiency](https://arxiv.org/abs/2508.06978), analyze energy implications for decode. Byte counts here cannot establish energy savings.

These are primary preprint records and abstract-level comparisons. No priority claim follows. A defensible contribution would require a measured CPU-only advantage against matched controls and a clearly distinguished mechanism.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
