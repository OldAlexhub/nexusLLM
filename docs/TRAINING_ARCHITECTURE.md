# Training architecture and audit

The starting point was the Phase 7 branch at `f402f3d`. Existing Studio, PostgreSQL, Jobs, TrainingRuntime, adapter evaluation, llama.cpp pooling and the local LoRA worker already handled explicit JSONL uploads, base verification, training leases, replay KL and inference. Academy could export revalidated examples. The missing link was an owner-authorized path from reviewed evidence to repeatable experiments with an independent report. Replacing this stack would have duplicated its application permissions and model checks.

## Execution path

`Automation.scheduleDue → Continuous.due → training.cycle → Academy.export → Training.addDataset → Training.create → training.run → PyTorch → safetensors + GGUF → training.cycle → ChatService → assess`

The leader claims one due program using a row lock with skip-locked semantics. A persisted job owns each cycle. The planner rechecks permissions and current resources. Source rows are locked during snapshot registration. Snapshot, membership, run and job records share a transaction. Only training jobs start Python. Studio previews revalidate Academy examples and can run their existing independent graders. A model or optimizer never runs in the preview handler.

The private worker uses the pinned local environment in offline mode and refuses remote model code. It checks loss, gradients, updates, memory and time. The application checks the worker lease, base digests, result manifest and GGUF layout. Evaluation reopens the exported adapter through llama.cpp. A validated artifact can still fail independent tests.

## PostgreSQL

`pg_026_continuous` adds programs, snapshots, source lineage, trials, quarantined imports and a research archive flag on training runs. Existing training data and production bindings are retained. Attempt invalidation or deletion quarantines linked snapshots. Policy changes disable programs. An independent database trigger refuses research approval. The prior legacy approval path remains for legacy runs.

Stop writers and back up PostgreSQL and private storage before migrating. The normal startup migrator applies versioned SQL. `scripts/rollback-phase8.sql` reverses an unused migration and refuses a downgrade with research records. Restore the pre-migration backup in that case. Older rollback drills now remove Phase 8 first.

## Scope

The scheduler reuses Phase 5 resources and durable Jobs. It does not create a new inference backend, train from raw conversation history, dispatch remote GPUs, install packages automatically or implement model competition. Storage and DB writes cannot form one atomic filesystem transaction. Inspect orphan directories after an interrupted transaction.
