# Executive research summary

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

**Decision.** Keep standard inference as the default. For a model run with a small explicit direct-read pool, enable decaying frequency before considering speculative reads. Use saved prefix state for identical high-reuse inputs where the state can be validated and isolated. Treat the chat adapter as experimental.

## What changed

- **Expert retention.** A sweep touches 15 other layers with eight experts each. The 120 distinct intervening keys exceed the 65 direct slots. LRU had no decode hits. On the greeting, decay hit 191 of 1,024 requests, saved 18.45% of aligned decode traffic and improved average paired speed by 21.27%. The supplier figures were 125 hits, 11.94% and 15.19%. Each comparison has five matched blocks. All 30 streams matched the archived reference digests. Median paired drive reads fell 12.02% and 6.61%.
- **Model access.** The 30.53B Qwen3 MoE loaded from a verified SSD copy. Its 18,550,716,416 bytes of tensors fit the installed 32 GiB. At a 256 MiB direct cap its peak worker working set was 1,180.97 MiB. Separate mappings also ran. This demonstrates a small local pool and working set. Windows can retain other pages.
- **Repeated work.** With 160, 672 and 1,376 tokens restored, median worker prompt CPU savings were 76.07%, 93.21% and 97.97%. The external state check is included in preparation savings, excluded from the worker CPU counter. Identical prefixes only.
- **Useful answers.** On 12 exact-answer tasks, Qwen3 passed nine overall and eight within the frozen 120 s worker cutoff. The small Qwen2.5 model passed four in 5.467 s. OLMoE passed none in 43.235 s. With a stricter latency goal the small model is attractive. Qwen3 needed 120.609 s and about 240.36 GB of drive reads to finish. The last correct answer missed the cutoff.
- **Integration.** An isolated Nexus conversation went through the registry, chat preparation, lease and completion adapters. The text matched via the streaming interface. The adapter buffers output, adds startup cost and accepts only a pinned OLMoE in a test or development process.

## Decision limits

The 50% traffic objective was missed. The predictors wasted too many bytes. A larger model produced more correct short answers on this panel, but there is no matched stock Qwen3 test, no sustained Qwen3 throughput result and no evidence of greater capacity than installed RAM. A 15-minute profile stopped early. The intended server was unavailable. These are material limits on deployment and scientific generalization.

Traceable sources are [paired rows](tables/MOHAMEDGAD/paired.csv), [worker rows](tables/MOHAMEDGAD/trials.csv), [reuse](tables/MOHAMEDGAD/reuse.csv), [answers](tables/MOHAMEDGAD/quality.csv) and [integration](results/MOHAMEDGAD/integration.json).

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
