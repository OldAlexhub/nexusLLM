# Verified response distillation

The optional Academy SFT filter retains the actual answer from a prior identified model attempt only when that attempt has a model digest, an exact passing grade, current approval and a second passing independent check. Teacher mistakes, unverified grades, subjective questions and revoked records cannot become distilled targets. The independent canonical answer remains part of the source fingerprint. The snapshot digest binds the actual target. The original attempt records the model identity and verifier. A sample passing an automatic check can still need editorial review.

Use **New experiment → Use independently verified teacher answers for SFT**, then inspect the selected examples. An insufficient pool must be expanded through further eligible practice. No external teacher endpoint is invoked.

The separate retention KL option compares distributions from the frozen foundation on replay positions. It does not establish knowledge transfer from a stronger model. This release has no experimental claim of stronger-teacher transfer, cross-tokenizer logit alignment or improved reasoning from distilled answers.
