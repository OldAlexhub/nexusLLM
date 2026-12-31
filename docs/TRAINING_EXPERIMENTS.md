# Experiments on the local RTX 5080

31 December 2026 · Windows x64 · PyTorch 2.14.0+cu130 · seed 42 · Qwen2.5 0.5B Instruct. Training used the original safetensors. Generation used a separate llama.cpp CPU server and the Q4_K_M deployment. All data in this report is synthetic.

## Controlled results

Scores count correct answers using fixed rules. Policy uses 16 held-out phrasings of eight synthetic Harbor Desk facts. General uses 16 arithmetic, instruction and fact checks. Math uses eight separate percentage prompts. Cases are development probes already visible to the experimenter. No protected promotion cases entered training or selection.

| Trial | Steps / selected | First → last train loss | Held-out CE before → selected | Policy | General | Math | Peak reserved VRAM MiB | Loop s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Frozen base | — | — | — | 0 | 15 | 5 | — | — |
| A interrupted | 8 / 4 | .034 → .002 | .128 → .001 | — | — | — | 1628 | 4.50 |
| B domain | 32 / 32 | 1.479 → 1.002 | 1.984 → .726 | 4 | 14 | 2 | 2384 | 5.20 |
| C replay | 32 / 32 | .996 → 1.123 | 1.984 → .731 | 2 | 16 | 2 | 2792 | 5.52 |
| D replay + KL | 32 / 32 | .996 → 1.257 | 1.984 → .798 | 3 | 15 | 3 | 2792 | 7.55 |
| E continued B | 16 / 16 | .016 → <.001 | .268 → <.001 | 4 | 15 | 7 | 1802 | 5.58 |
| F fresh cumulative | 48 / 32 | 1.479 → 1.091 | 1.433 → .659 | 0 | 15 | 5 | 2384 | 8.56 |
| G math specialist | 16 / 16 | .034 → <.001 | .128 → <.001 | 0 | 15 | 7 | 1802 | 2.77 |
| H DPO | 16 / 8 | .693 → .013 | .128 → 2.400 | 0 | 14 | 2 | 1278 | 5.02 |
| I packed INT4 | 32 / 32 | 1.547 → 1.122 | 1.951 → .555 | 4 | 13 | 2 | 1272 | 7.16 |

A used short inference probes and was repeated without interruption. B and G are the two distinct specialty adapters. B, C, D and I used the same number of optimizer updates, batch size two, rank four, learning rate .001 and eight policy validation examples. B cycled through 48 domain rows. C and D interleaved 16 auxiliary examples with those 48. Domain exposure therefore differs. D applied weight-one KL on replay rows. The replay intervention preserved more general answers while hurting percentage performance.

E added 32 percentage training examples after B. F used the union from a fresh base with the same overall step count. B repeated some domain examples before E. F cycled the combined pool. F's validation included policy and math, E's only math. Training order, selection and sample weights are confounders. H reports the preference objective for training and chosen-response cross-entropy for validation. I's starting validation uses a quantized reference. Peak reserved VRAM is PyTorch allocator telemetry. The wall time to load weights, start runtimes, wait for resources and score answers is additional.

## Experiment J

Two scheduled cycles each began with nine synthetic corrections, a supported Phase 6 weakness, Academy practice and explicit fixture approvals. The automatic builder retained eight distinct examples, split six and two. Each candidate ran 12 CUDA updates at .0003, saved progress, loaded and answered 16 fresh development probes. Each was deliberately quarantined after the evaluation to test source withdrawal.

| Cycle | Held-out CE | Target /4 | Transfer /4 | Retention /8 | Decision |
| --- | --- | --- | --- | --- | --- |
| [First](../benchmarks/results/phase8-cycle.json) | 2.471 → .785 | 0 → 0 | 0 → 0 | 6 → 7 | Insufficient evidence |
| [Repeat](../benchmarks/results/phase8-cycle-repeat.json) | .690 → .341 | 0 → 1 | 0 → 0 | 6 → 7 | Below threshold |

The generated examples changed between cycles. They test repeated operation with different samples. In the second cycle only one training row was a percentage problem and both validation questions were multiplication. A lower validation loss cannot show mastery of percentages. Use deterministic arithmetic and gather more varied, independently checked transfer evidence.

## Reproduction

Use a development checkout with the [local assets](TRAINING_COMPATIBILITY.md) and repository Node dependencies installed. Run from the repository root. The PostgreSQL harness creates disposable schemas. It never targets the running application database. The scripts overwrite their corresponding synthetic JSON reports. Save a copy first if comparing versions.

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/training/experiments.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/training/cycle.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/training/cycle.mjs --repeat
node scripts/test-postgres.mjs --script --import tsx benchmarks/training/search.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/training/verify.mjs
.nxllm-dev\runtime\training-cuda\python-3.12.10\python.exe benchmarks/training/instability.py
node --import tsx benchmarks/training/audit.mjs
```

The [A–I evidence](../benchmarks/results/phase8-experiments.json) contains seed, source rows, output hashes, measurements and paired responses. [Search](../benchmarks/results/phase8-search.json), [device and transfer checks](../benchmarks/results/phase8-verification.json) and [fault evidence](../benchmarks/results/phase8-instability.json) are separate. Run the audit on the machine holding the corresponding ignored `.nxllm-dev/phase8-lab/training/<tenant>/runs/<run>` directories. It checks recorded bytes and counts without promotion. The worker evolved during the study. Use each record's worker SHA for provenance. The second J cycle used the final worker. The older INT4 record's generic BF16 label describes compute precision. Its 168 packed layers and method identify the four-bit representation.

The primary comparison is one seed on one small model. There is no statistical claim of broad improvement. Compare additional seeds, target-specific validation and the retrieval baseline before extending training.
