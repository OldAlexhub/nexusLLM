# Post-pilot extension, 1 January 2027

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

After direct and mapped agreement at all three small Qwen3 budgets, transfer the unchanged 12 cases to the 256 MiB direct Qwen3 MoE path at batch 8 and maximum 12 generated tokens. Prompt encoding appends an empty thinking block. One run per case. Retain model-specific prefill refusals if the live set exceeds 87 slots. The observed 87 slots cannot guarantee a batch of 32. Eight tokens select at most 64 distinct experts per layer. Report both the overall count and the 120 s cutoff. The original matched dense controls are read from their checkpoints. This comparison is exploratory and sequential. No tuning on answers. The cap sweep can extend to 2 and 4 GiB after the 1 GiB test if admitted. Ceiling of 15 additional minutes of live work. The owner allowed a host-local 28 GiB working quota for the SSD stage. No other limits change.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
