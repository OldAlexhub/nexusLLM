# Model generations

The append-only generation record binds a stable ID to a scoped slot, frozen run, selected arm, parent ID, artifact fingerprint, time and approval method. The arm retains the foundation model and optional adapter lineage. Each lineage entry identifies a training run, proof hash, dataset ID and digest, technique, base revision, scale and artifact. Inspect the full comparison when a generation's status changes.

- The initial promotion has no parent generation. Its frozen foundation remains the original recovery anchor.
- A replacement references the prior generation in the same slot. The previous run becomes historical. The slot points to the new generation only after the checking gate admits it to traffic.
- A rollback preserves both branches, quarantines the failed run and records the checked path and selected destination. Unpromoted rejections stay in competition history without receiving generation IDs.

Use **History** to filter by date and inspect the decision and lineage. For a fresh historical comparison, enter a matching reference configuration in Arena and supply a new compatible panel. Previously stored scores on different questions cannot establish a longitudinal change. Historical replays still require accessible files, current permission and valid provenance.

The owner board is a bounded recent view. It loads up to 100 competitions, 200 generations, 100 events and 200 individual health records, plus aggregate windows. The database retains earlier records. Stable historical identity does not guarantee old files are still available. Keep compatible model backups separately.
