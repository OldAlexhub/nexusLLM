# Llama Cpp Comparison

B uses stock nonmapped loading. H uses a mapped hybrid worker for one request. M uses explicit unbuffered reads with decay. A denotes stock mmap and L mapped decay. All five use a new process per block item, including the H session wrapper. The driver disables warmup and repacking. No production default comparison is implied.

pair0B took 13.71 s, with 4.2231 GB of drive reads, 37.69 decode tokens/s and 4112 MiB peak working set.

pair0H took 3.44 s, with 0.0034 GB of drive reads, 8.58 decode tokens/s and 581 MiB peak working set.

pair0M took 41.13 s, with 9.9606 GB of drive reads, 0.66 decode tokens/s and 594 MiB peak working set.

The initial request asked for the second item in a list. All three generated the same 12 tokens, omitted the required bare answer and reached the limit. H and M agreed on serialized logits. B differed. Digest disagreement proves a byte difference but gives no bound on its magnitude. The first block crosses a workload change, cache warming and a safety interruption.

Mapped ATLAS averaged 3.984 seconds versus 1.657 for stock mmap. The five-pair difference was +2.327 seconds (paired t interval +1.535 to +3.118). Excluding interrupted block zero left +2.257 seconds across four uninterrupted blocks. All differences favored stock. Exact two-sided p was 0.0625. The mean drive difference was +1.59 MB, with an interval from -2.00 to +5.18 MB.

Stock A and B had identical output IDs and logits in five blocks. L, M and H agreed with one another. L and A matched IDs on four of five and logits on none. The Arabic sequence first diverged at generated token eight. These elapsed times do not establish fidelity-matched superiority.

On the first prompt, adding the stock routing callback changed no logits. The ATLAS maximum absolute difference from stock was 2.25943. Swapping only the CPU plugin into the stock stack reproduced the ATLAS logits for both the first and Arabic prompts. On those prompts the independent byte check compared 21.50 and 29.11 GB of bound expert data, including repeated checks, without a mismatch. This isolates a build difference, not its exact numerical cause.

The stock guard counts nearly the full file toward physical and committed memory. File mappings may be clean and discardable. A conservative overestimate is plausible, but a lower safe bound for Qwen has not been validated. No guard was loosened.

I rebuilt the same Alder Lake backend in four configurations, independently switching the llamafile matrix kernel and the ATLAS address lookup patch on or off. I compared active expert binding with a route observer on stock weights. With GGML_LLAMAFILE enabled, both test prompts matched the original stock logits, expert order and IDs in every configuration. With it disabled, both reproduced the old differences even without the patch.

With the kernel off, the first logit row differed in both prompts. Peak absolute differences were 2.259 and 3.076 up to and including the first divergent token. Both traces first changed expert order at router group eight and changed the top-eight set at flattened position 100. Each file supplied the same 4,211,730,432 tensor bytes. These results identify the build switch for this CPU and model. They do not identify a faulty arithmetic instruction.

After matching kernels, all ten pairs agreed on full logits. At batch 8, stock averaged 1.873 s and ATLAS 3.791 s. At batch 64 they averaged 1.555 and 2.682 s. The wider batch was quicker within ATLAS. It did not beat stock. These follow-ups were exploratory and ordered by batch.
