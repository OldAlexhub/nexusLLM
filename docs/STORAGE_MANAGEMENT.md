# Storage and retention

Choose **Recovery → Inspect storage**. This reads configured local data, model and runtime roots and PostgreSQL relation sizes in the active schema. It reports totals by group, the largest relations and whether a scan was partial. The bound is 10,000 directory entries per root with a depth limit of 16. Symlinks are skipped. Shared or nested roots can overcount. External reference models, PostgreSQL WAL, system temporary folders and a separate archive destination may require additional space.

Soft storage quota is in MiB. Zero disables it. When enabled, incomplete inventory or a total over the cap defers managed studies, training and evaluation. Data-volume reserve additionally gates heavy dispatch. Per-job and training limits remain in force. An operator can still fill a disk with independent work. Check every physical destination before a backup.

The cleanup preview considers only regular files matching `scratch_[a-z0-9]+.tmp` in `lifecycle-scratch` under the configured data root. Default retention is 90 days. Manual confirmation or opt-in scheduled cleanup is required. A missing directory or empty preview is normal. No cleanup operation removes weights, training checkpoints, approved generations, previous champions, backups, task deliverables or failed evidence. Source services retain their own retention controls.

Inspect the source manifest, adapter lineage, comparison history, active bindings and recovery copies before manually retiring anything. Verify an independent copy first. Model removal and experiment archiving check evolution references. Archive rotation and systematic pruning of historical reports remain operator responsibilities.
