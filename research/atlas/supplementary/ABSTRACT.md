# When recency fails in SSD-backed mixture-of-experts inference

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

A mixture-of-experts model may revisit the same experts on consecutive tokens and still miss every lookup in a small global cache. I study this failure on a 32 GiB Windows workstation. In an OLMoE trace, 120 distinct intervening experts separate successive visits to a layer, exceeding a 65-slot cache. Global least recently used replacement recorded zero hits on 16,384 decode lookups. I implemented a decaying frequency counter in a direct-read CPU backend and compared three execution paths in five shuffled blocks per prompt. Against direct recency replacement, the new policy reduced aligned decode bytes by 18.5% and 11.9% and increased mean paired throughput by 21.3% and 15.2%. Mapped views had the highest median rates under uncontrolled operating-system caching. A second architecture, Qwen3-30B-A3B, produced matching two-token outputs and logit streams through both paths with a 256 MiB expert budget. Separately, restoring identical Qwen2.5 prefixes cut median prompt CPU time by 76–98% in the initial three configurations. These results support selective reads and exact reuse on this machine. In a sequential extension, Qwen3 solved eight of twelve tasks within 120 cumulative worker seconds versus four for the smaller dense control. No tested payload exceeded installed RAM.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
