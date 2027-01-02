# Intelligence Evaluation

On the frozen OLMoE set, 0 of 110 completed requests matched after trimming and case folding. 0 matched case exactly. 104 reached the token ceiling. 30 included the expected string as a separate span. Echoes and intermediate values can inflate that last count.

The set reuses 100 archival prompts and adds five casing and five multi-step items. Several share templates. The denominators count prompts, not statistically independent reasoning skills. SQL, programming and multi-step outputs received 64 tokens and other tasks 32. The warehouse items test retrieval within a 512-token context. This is not a long-window stress test.

The archived Qwen run scored 27/100 at 12 tokens. It has a different stopping budget. No causal model ranking follows. Numerical equivalence, exact formatting, reasoning and system throughput are separate outcomes.

A separate 160-token diagnostic added a final-answer instruction to one item per category. Four of 12 marked answers matched. Three responses reached the limit. Geese with a trailing period was a formatting miss. The logic answer named Ava instead of Dan. A correct count of two was justified with the wrong values. Longer output alone cannot establish reasoning quality.

The embedded OLMoE Instruct template matched the AllenAI tokenizer configuration. BOS and EOS are both 50279. The wrapper uses an explicit BOS, role boundaries and a trailing newline. Generation stops at EOG. See olmoe.json, tokenizer-reference.json and diagnostics.csv.

Under the same new tasks and ceilings, Qwen Q4 scored 32/110 with 46 at the ceiling. Different tokenizers and chat conventions remain. These observations do not compare BF16 reasoning.

arabic | 0/10 exact, 10 at cap.

business | 0/10 exact, 10 at cap.

data | 0/10 exact, 10 at cap.

document | 0/10 exact, 10 at cap.

egyptian | 0/10 exact, 10 at cap.

english | 0/10 exact, 10 at cap.

instruction | 0/5 exact, 0 at cap.

logic | 0/10 exact, 9 at cap.

math | 0/10 exact, 10 at cap.

multi | 0/5 exact, 5 at cap.

programming | 0/10 exact, 10 at cap.

sql | 0/10 exact, 10 at cap.
