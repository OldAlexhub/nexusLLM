# Kernel Fidelity

I rebuilt the same Alder Lake backend in four configurations, independently switching the llamafile matrix kernel and the ATLAS address lookup patch on or off. I compared active expert binding with a route observer on stock weights. With GGML_LLAMAFILE enabled, both test prompts matched the original stock logits, expert order and IDs in every configuration. With it disabled, both reproduced the old differences even without the patch.

With the kernel off, the first logit row differed in both prompts. Peak absolute differences were 2.259 and 3.076 up to and including the first divergent token. Both traces first changed expert order at router group eight and changed the top-eight set at flattened position 100. Each file supplied the same 4,211,730,432 tensor bytes. These results identify the build switch for this CPU and model. They do not identify a faulty arithmetic instruction.

After matching kernels, all ten pairs agreed on full logits. At batch 8, stock averaged 1.873 s and ATLAS 3.791 s. At batch 64 they averaged 1.555 and 2.682 s. The wider batch was quicker within ATLAS. It did not beat stock. These follow-ups were exploratory and ordered by batch.
