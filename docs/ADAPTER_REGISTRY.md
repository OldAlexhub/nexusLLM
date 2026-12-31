# Private adapter registry

A training run ID identifies one immutable candidate version. Read the foundation digest, dataset, parent ID, configuration, tensor changes, checkpoint and GGUF SHA-256 together. Training status, independent trial stage, quarantine, archival and legacy approval are separate properties. The Candidates tab links the selected base, parent, dataset and derived run and shows answer-level evidence where available.

A stopped research experiment can be archived. This denies subsequent evaluation, continuation, export and resume and blocks descendant reuse. Complete bytes remain on private storage. Partial files are cleaned only for a stopped, archived run. Existing approved production models cannot be archived through this control.

## Transfer

1. Export a private completed research GGUF from Candidates only with permission to move its learned contents. The version-one JSON bundle includes the GGUF, adapter method, rank, alpha, targets, origin and base, revision and dataset fingerprints. It excludes raw data, optimizer and credentials.
2. Transfer the bundle yourself using approved private storage. Independently compare its digest with the source run. A checksum does not authenticate a sender.
3. Select the identical licensed deployment on the destination and import. The server requires a matching revision, model checksum, GGUF checksum, tensor names, scaling and shape. Size is limited to 32 MiB of adapter bytes. Duplicate imports are rejected.
4. Imports remain in the recipient's private quarantine. Untrusted bytes are never handed to native inference. Cross-host activation and reauthorization of source lineage remain unsupported. The local drill verified rejection, quarantine and archival on one machine.

Only locally trained, current, private candidates can use the research evaluation API. No import, evaluation or readiness verdict grants production approval.
