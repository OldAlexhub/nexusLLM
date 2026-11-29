# Local training and evaluation

Training Center performs supervised LoRA training on pinned original **Qwen2.5 0.5B/1.5B Instruct or Qwen3 4B Instruct 2507** weights. The worker freezes the base model and optimizes low-rank parameters on the attention query/value projections. CPU float32 remains the default for the smaller Qwen2.5 bases; an optional, separate CUDA runtime supports bfloat16 base weights and float32 adapters. Qwen3 4B requires CUDA and uses activation checkpointing. Knowledge uploads and instructions remain separate specialization mechanisms.

## Workflow

1. Install the training runtime and original training weights from Training Center. Windows x64 is supported. No system Python, administrator installation, remote account or paid API is required. Downloads require internet access; training and inference then operate locally.
2. Import the matching verified Qwen2.5 0.5B/1.5B Instruct or Qwen3 4B Instruct 2507 Q4_K_M GGUF in Model Manager. Select the separate GPU runtime for Qwen3 4B. The original training weights are shared under the configured model directory; the GGUF is the inference base. Larger original weights are an additional download; the existing server GGUF files are preserved.
3. Save 6–10,000 approved JSONL records, no more than 8 MB. Each has `prompt` and `response` strings. Optional `split` values must label every row as `train` or `validation`; otherwise a deterministic split reserves 20%, with at least two held-out records. Duplicate normalized prompts are refused. No uploaded code runs.
4. Name an adapter, select the dataset and deployment base, and start a short run. Rank 4, 20 steps, 128-token sequences and learning rate 0.0002 are starting settings, not a quality guarantee. Overlong examples fail instead of silently truncating approved responses.
5. Inspect progress, failures and held-out loss. Cancellation retains the latest complete checkpoint (every five steps and at completion). Resume reuses the immutable dataset and settings. Redeployment/shutdown recovery uses durable jobs, lease checks and an OS file lock to prevent two workers writing the same checkpoint.
6. Choose **Evaluate before approval**, then compare the private candidate with its matching base on at least four independent domain/general questions. Return to Training Center to inspect the actual answers, total checks, gains and regressions. Approval requires a current evidence review and explicit acceptance of any lost answers or worsened held-out loss. If no matching comparison exists, the owner must explicitly acknowledge unevaluated answer quality. Approval also checks the adapter checksum and evidence that weights changed. Approved adapters are available only within their workspace.
7. Select the adapter in a specialist; its matching base model is selected automatically. Test answers, publish a new version, and use the specialist's existing API. Roll back by selecting an earlier published version. Base weights are never overwritten.

Example record:

```json
{"prompt":"How do I contact support?","response":"Contact our approved support mailbox.","split":"train"}
```

Private datasets, optimizer checkpoints and adapters are stored below the application's persistent `training/<tenant>/` directory and belong in its Nexus backup. User-specific dataset/run history is private to its creator. Adapter approval makes the named adapter available to that workspace's specialists; it does not expose training examples or files through an API.

## Preparing examples from reviewed conversations and documents

In Training Center, open **Prepare a dataset from reviewed conversations or documents**. Select one of your own private
conversations and a completed question-and-answer pair. Failed, cancelled and replaced answers are excluded.
Edit the prompt so it stands alone, correct the response, remove sensitive details and approve that example.
Every edit clears its approval checkbox. Repeat across conversations, then add the reviewed examples to the
dataset editor. Normalized duplicate prompts are refused; adding examples preserves the existing editor text.

The draft holds up to 200 reviewed examples at a time in this browser tab. It is not saved until you name,
approve and save the dataset. The existing backend validates the final 6–10,000 examples, stores the private
immutable dataset and creates a deterministic held-out split. Explicit split labels, if used, must be provided
for every record. Saving a dataset does not start training or approve an adapter. A saved dataset is a separate
approved copy; deleting its source conversation does not remove that training dataset.

This supports controlled learning from human-reviewed corrections. It does not harvest conversations, assess
factual correctness automatically or train on unreviewed AI output. Add independent evaluation cases to check
that a resulting adapter improves useful behavior rather than memorizing these examples.

For company documents, choose the knowledge collection, search for a passage, and select **Review this passage**. Write a standalone question, correct the response and approve it. Source document ID, version and SHA-256 remain attached to the example. Saving checks that each source is still indexed, unexpired, in the same workspace and unchanged; concurrent source edits cannot approve stale provenance. The approved dataset is an independent copy, so later deletion of its source does not remove it. A checkbox marks general skill examples for replay. No background training or model-generated approval occurs.

## Resource and dependency boundaries

- Only the pinned Qwen2.5 0.5B/1.5B and Qwen3 4B Instruct 2507 architectures are supported. Qwen3 requires at least 6 GiB host budget and 10 GiB VRAM budget plus the unchanged reserves; CPU training of 4B, QLoRA and multi-GPU are unavailable. Catalogue support alone does not establish successful training; see recorded measurements.
- CPU training requires a host RAM budget of at least 4 GiB for 0.5B or 8 GiB for 1.5B, plus a 1.5 GiB system reserve. CUDA requires at least 4/6 GiB of host budget respectively and an explicit 4–12 GiB GPU budget, plus 2 GiB free device reserve. Both are checked before execution; the GPU allocator is capped and checked during steps. These minima do not guarantee that every rank/sequence configuration fits.
- The worker uses at most four CPU threads and respects a lower configured thread limit. The queue runs one training job at a time per runner; the engine's external reservation accounts for host training memory alongside inference.
- The parent monitors process memory, available system memory, job ownership and owner authorization. The Python worker also checks its memory/time limits. These are monitored limits, not an operating-system memory sandbox.
- CPython, pip, the training base and all 46 Python wheels have pinned URLs and SHA-256 checks. Dependencies install in the application-managed runtime directory. Training disables remote model code, telemetry and Hugging Face network access; application/database/Nexus secrets are excluded from the worker environment. Installations and training share a database lifecycle lock: an installation cannot replace dependencies while training is queued/running, and training cannot start during an installation. Readiness binds the complete wheel-lock hash.
- The current implementation trains LoRA directly with PyTorch and exports PEFT-compatible safetensors plus a GGUF LoRA adapter. It does not require the PEFT package.

## Optional GPU installation and replay

Install the optional GPU runtime in Training Center only on a host with a compatible NVIDIA GPU. It uses a separate `training-cuda` directory and pinned PyTorch `2.14.0+cu130` wheel. Installation checks an actual CUDA tensor operation; each training run also requires bfloat16 support and rechecks available VRAM. The installer needs 12 GiB disk headroom. The application does not install a GPU driver or silently fall back to CPU. SERVER-OAH's CPU configuration does not imply GPU availability there. NVIDIA vendor component terms apply separately; see [license inventory](LICENSE_REGISTRY.md).

Approved JSONL examples may include `"purpose":"domain"` or `"purpose":"replay"`. Omitted purpose preserves the existing dataset format. Both kinds train on the approved response; interleave general replay with domain examples to rehearse existing skills. With **Replay retention strength** above zero, replay steps additionally minimize KL divergence from the frozen base distribution on the approved assistant-token positions. The base teacher is run locally with the adapters disabled. This is a bounded retention method, not a guarantee against forgetting. It does not inspect or learn from the final test answers.

Use disjoint held-out domain and general checks. Keep all paired runs, seeds, answers and regressions. The explicit random seed defaults to 42; old default CPU checkpoints retain their configuration identity. CUDA kernels are not forced deterministic. The seed/device/retention setting is bound into new checkpoint identities, and changing it cannot resume an incompatible checkpoint. Weights remain private until the existing answer-review approval workflow is completed.

The fixed three-seed experiment is [retention-training.mjs](../benchmarks/reasoning/retention-training.mjs), with explicit model selection. It compares base, domain-only LoRA, replay plus KL LoRA, and actual lexical document retrieval. Replay uses twice as many updates with equal domain-example exposures; it is not an equal-compute comparison or an isolated KL ablation. Sixteen narrow general controls cannot establish general capability preservation. Only a completed raw report establishes that a run occurred.

Actual Qwen3 4B CUDA training and CPU GGUF adapter inference now pass this study. Across seeds 42/43/44, domain-only scored 14/16, 16/16 and 16/16 domain answers, with one general regression in seed 42. Replay plus KL scored **16/16 domain answers and 16/16 controls in every seed**, against base 0/16 and 16/16 and retrieval 15/16 and 16/16. This is a narrow synthetic-policy result; all six adapters remain private and unapproved. The 0.5B study's negative results remain published. [Settings, uncertainty and complete evidence](BENCHMARKS.md#larger-model-training-and-retention-29-november-2026). The implemented 1.5B configuration has not yet undergone a real training run.

The November 29 dependency audit found advisories in the previous Transformers/setuptools pins. Both locks now use Transformers 5.24.1 and setuptools 84.2.1; the updated 46-version OSV query returned no matching known advisories. This is an advisory lookup, not a proof that binaries, CUDA or drivers are vulnerability-free. Both installed runtimes pass `pip check`. A [real retained CPU checkpoint](../benchmarks/results/2026-11-29T20-51-30-426Z-checkpoint-upgrade.json) created under Transformers 4.57.6 resumed under 5.24.1, completed step 10 and exported its adapter. The tokenizer API change was handled explicitly to preserve legacy token sequences.

## Recorded acceptance

`tests/integration/training.e2e.test.ts` uses a real CPU worker and disposable PostgreSQL database. The November 28 development run trained 135,168 parameters on four synthetic examples, cancelled after checkpoint 5, resumed to step 10, evaluated two held-out examples and served a nonempty answer with the approved GGUF adapter. Held-out assistant-token loss changed from **1.817797** to **1.148235**. This tiny fixture proves workflow execution and recoverability, not useful domain specialization or general accuracy. The generated local evidence is `.nxllm-dev/training-acceptance/report.json`; weights and private datasets are never committed.

## Evaluation screen

Save up to 20 prompts and expected answers, then evaluate one or two models/specialist draft snapshots. Checks support normalized exact text, contained text, finite numeric answers and equivalent JSON. Each answer, pass/fail result, output-token count and measured latency is persisted; results export as JSON. Jobs are cancellable and resume completed answer checkpoints after restart. Personal memory is excluded; knowledge retrieval uses the current collection contents, so a changed collection changes the experiment.

Text checks are deliberately narrow and may miss semantic errors. Inspect the actual answers, use independent held-out questions and test more than this small acceptance fixture. Screen latency includes the current model/cache/loading conditions; use the research benchmark harness for controlled performance comparisons.

### Private candidates and approval evidence

The Evaluation selectors include the creator's trained private candidates and the workspace's approved adapters. Candidate evaluation rechecks training permission, owner, workspace, matching base and adapter checksum before/after answers. The frozen target includes the adapter hash; a changed candidate cannot continue an old evaluation. Normal chat, public APIs and specialist configuration still require approval. Evaluation never changes approval state.

Training Center summarizes up to the latest 100 completed paired comparisons for that candidate. A qualifying comparison has 4–20 cases, exactly one base and one adapter target, matching verified base/adapter identities, identical configuration apart from the adapter, no knowledge retrieval or memory, and one recorded answer per case/target. Scores are recomputed from actual answers. Old, incomplete or incompatible records remain visible in Evaluation but do not count as matching evidence. Individual lost checks are reported even when the overall score improves.

Approval binds the displayed comparisons to a review token, serializes against evaluation saves, verifies current model/adapter bytes and records the decision in the audit trail. New evidence invalidates stale reviews. The Studio approval endpoint now requires `confirm: true`, `answerReview.token` from `GET /api/studio/training/runs/:id/review`, and explicit `answerReview.acceptRegression` or `answerReview.acceptUnevaluated` where applicable. The existing `acceptRegression` field separately acknowledges worsened training loss. This permits an informed owner decision; it does not certify general quality or require a universal accuracy threshold.

A retained copy of the measured Harbor Desk adapter was evaluated privately against eight general controls using the application's evaluation prompt, temperature 0, seed 42 and 512-token answer cap. Base **8/8**, candidate **2/8**: six lost checks. Approval without acknowledgment was refused, and the candidate remained unapproved. No retraining or production publication occurred. [Actual answers, identities and gate outcome](../benchmarks/results/2026-11-29T18-35-05-018Z-adapter-review.json).

Reproduce with the retained artifact from the earlier domain experiment:

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/adapter-review.mjs
```

The fixture reconstructs that checksum-verified run only inside a disposable database; it is not a general adapter import feature. New runs of `domain-training.mjs` now use private candidate inference and leave the adapter unapproved.

## Domain adaptation experiment (29 November 2026)

A predeclared single CPU run used an original synthetic Harbor Desk support-policy dataset: 48 training questions, 8 validation questions, 16 independent test questions and 8 unrelated controls. The three domain splits use distinct wording about the same eight policy facts; this tests adaptation to known domain facts, not discovery of unseen facts or general reasoning. No customer data was used.

Qwen2.5 0.5B trained rank-8 query/value LoRA for 240 steps at learning rate 0.0005, 128-token sequences and a 4 GiB job budget. Training took 164.406 seconds. Both before/after answer runs used the same quantized base, instructions, temperature 0, seed 42 and 64-token output limit, with no knowledge retrieval or memory. No hyperparameters were selected using the test answers.

| Check | Before | After |
|---|---:|---:|
| Held-out domain exact answers | 0/16 | 12/16 |
| General controls | 8/8 | 2/8 |
| Validation assistant-token loss | 1.993192 | 0.027914 |

The domain improvement comes with substantial regressions. Three domain answers confused the damage-report period with the return or warranty period; another omitted UTC. Several unrelated arithmetic and factual answers became wrong. One control failed the strict wording check by answering Cool instead of cold. **This adapter is unsuitable as a general replacement**, and lower validation loss alone is not a release-quality gate. It was approved only inside the disposable benchmark database to exercise inference and was not published or deployed.

[Fixed original fixture](../benchmarks/reasoning/domain-training-cases.json) and [raw before/after answers, losses, checksums and settings](../benchmarks/results/2026-11-29T18-17-10-737Z-domain-training.json). Adapter files remain in the ignored local `.nxllm-dev/domain-training/2026-11-29T18-17-10-737Z` folder; hashes are in the report. This historical CPU study is separate from the later 4B GPU trials documented above.

Reproduce with existing verified local weights and runtime:

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/domain-training.mjs
```

The script uses disposable PostgreSQL and existing CPU/memory guards. It downloads no model, writes no production configuration and preserves the trained adapter locally for inspection. Independent task/control evaluation and explicit review are required before using learned weights in a deployed specialist.
