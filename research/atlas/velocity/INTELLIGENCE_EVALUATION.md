# Track B  /  held-out tasks

The historical 110-item sets remain untouched. OLMoE scored 0/110 with 104 capped outputs and Qwen3 Q4 32/110 with 46 capped outputs. Their archived templates and ceilings differ from this follow-up. See ../beyond-physical-memory/INTELLIGENCE_EVALUATION.md. A zero strict score can include explanations, echoes or a missing terminator.

The new fixtures were frozen in protocol.json before trials. Both fitting models received the same task wording through the respective historical chat wrapper. The 13 short tasks span arithmetic, logic, multi-step reasoning, Python, SQL, debugging, data, business, English, Arabic, Egyptian Arabic, instruction following and document comprehension. There is one task per category. Require an end marker and exact trimmed text, preserving case. Allow at most 48 predictions per short answer and 192 for the essay. The models use different tokenizers. No substring match earns credit.

| Outcome | OLMoE | Qwen3 Q4 |
|---|---:|---:|
| Exact short response | 0 | 7 |
| Unfinished at short limit | 9 | 3 |
| Completed, extra wording around the right result | 2 | 2 |
| Other completed wrong response | 2 | 1 |

The manual review supplements grades.csv, which uses a narrower punctuation test. OLMoE included a correct product and past tense inside longer responses, misvocalized the Jordanian capital and failed the reversal. Q4 added explanatory text on logic and debugging, and returned an incorrect count of distinct Python values. The remaining unfinished outputs cannot be treated as completed answers. There were no parser or model-load failures on these 28 records. Cross-model accuracy cannot diagnose numerical divergence. See quality-review.csv and raw/grade-*.json.

The essay requested 70 to 100 words about floating ice and aquatic life. Q4 stopped naturally at 92 words, covered density and insulation, but conflated cooling with freezing. OLMoE reached its token limit at 171 whitespace-delimited words, exceeded the range and stopped mid-sentence. Its discussion of neighboring molecules was unreliable. Neither receives an exact-match essay score. No external judge or perplexity evaluator was used. This is descriptive evidence from two fitting models. The original BF16 sum and age checks cannot establish broader superiority. No 235B model was evaluated.
