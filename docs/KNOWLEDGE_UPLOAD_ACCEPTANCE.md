# Knowledge upload acceptance — 30 November 2026

The previous UI put every selected file in one multipart request. It encountered
the application's 10-files-per-request limit or a gateway's aggregate body limit,
then displayed the unhelpful “The upload is too large.” message. Individual
documents also faced conflicting 50 MiB transport and 20 MiB binary-parser input
allowances.

Both Project Knowledge and Knowledge Bases now use the same queue. There is no
selection-count limit; Studio sends one file per request, displays transfer
progress, and continues after individual failures. Pause, resume, cancel waiting
files, and retry failed transfers operate on that queue. Saved files are separate
from successfully indexed sources. Browser files awaiting transfer require the
view to stay open; saved originals and indexing jobs are durable.

Knowledge uploads stream to disk with an incremental checksum. The default
individual-file allowance is 256 MiB, adjustable by platform administrators in
Studio from 1 to 1,024 MiB. Authorization, CSRF and audit checks protect changes.
The file allowance is checked while streaming; failed and truncated transfers
are removed. Duplicate/version decisions and job creation are transactional.
PDF/Office workers read their stored file directly, avoiding a second large
buffer in the HTTP process. Index writes and embeddings use batches of 64.

## Actual local validation

The tests use real Edge, the actual HTTP application, filesystem writes, parser
workers and disposable PostgreSQL. Inputs are synthetic documents; no embeddings
model is installed in the new upload fixture, so its retrieval checks use the
actual lexical index. Existing real-model, training and project tests are also
included in the expanded regression.

- One selection of 33 files: all 32 supported sources were indexed; an unsupported
  executable was rejected without preventing later files from arriving. The last
  source was retrieved from the database's search index.
- A valid image-heavy PDF containing **54,000,855 bytes** was uploaded, parsed,
  indexed and retrieved. This exceeds both previous individual-file allowances.
  Its image is referenced by the page, and searchable text states the test policy.
  This is not evidence that every 54 MB PDF or Office document can be processed.
- Reducing the allowance to 1 MiB rejected only that large file, removed partial
  storage, and allowed the next document to index. Increasing it in Studio and
  retrying transferred and indexed the same PDF successfully.
- Pause/resume and cancellation were exercised by delaying one real browser
  request, then allowing the actual server response. No upload response was
  fabricated. Repeated content was deduplicated.
- An interrupted input stream left no document or partial storage. Foreign
  workspace access, unauthorized setting changes, read-only uploads, invalid
  settings and missing CSRF headers were rejected.
- A malformed PDF displayed a failed indexing state while the next source
  indexed. Concurrent duplicates produced one source. A failed replacement kept
  the previous source searchable; a successful replacement superseded it while
  retaining history.

**224/224 checks across 34 test files passed**, including all unit tests and the
knowledge-upload, unified-project, server and workspace integration suites. This
is a selected regression, not a new clean full-suite claim. The earlier unrelated
live-research failure remains documented in the workspace acceptance report.
The production build and type checking pass. Vite retains a bundle-size advisory.

[Raw browser evidence](../benchmarks/results/2026-11-30-knowledge-upload-browser.json),
[expanded regression](../benchmarks/results/2026-11-30-knowledge-upload-regression.json),
[source hashes and validation](../benchmarks/results/2026-11-30-knowledge-upload-validation.json).

Reproduce after `npm run build`:

```text
node scripts/test-postgres.mjs tests/unit tests/integration/knowledge-upload.browser.test.ts tests/integration/server.e2e.test.ts tests/integration/unified-projects.browser.test.ts tests/integration/workspace.browser.test.ts
```

## Deployment and remaining resource boundaries

This change is local until its `main` commit is deployed through Nexus. It does
not modify SERVER-OAH, environment secrets, existing models or Nexus infrastructure.

The inspected Nexus source at `G:/Smart Windows Server Platform/packages/network/src/gateway.ts`
defaults to a **100 MB gateway request-body allowance**. The live deployment's
configuration was not inspected. Individual requests avoid counting a whole
collection against that allowance. Increasing Studio's per-file setting cannot
override an upstream gateway limit; a gateway rejection is reported on that file.

The binary parser still has bounded concurrency and memory, Office expansion
checks, 500 PDF pages, 50,000 workbook rows and 2 million extracted characters.
Knowledge processing permits up to 120 seconds per binary parse. Other workflows
retain their own budgets. A large complex document may therefore fail indexing
even if its transfer succeeds; it is never silently treated as ready. Storage
must accommodate originals, index data and backups.

Document indexing supplies searchable project knowledge. Model weight training
remains the separate reviewed-example and Model & Training workflow. This change
does not assert that uploading arbitrary documents trained a model.
