# Project source retrieval and scope correction — 30 November 2026

Questions about uploaded company documents could be rejected as outside the
project before those documents were consulted. Acronyms present only in
filenames were especially affected. Separately, the long-paragraph splitter
could omit unterminated PDF lines and parts of decimal values. Original uploads
were preserved, but some indexed passages were incomplete.

## Changes

- Scope classification and its independent audit now receive relevant filenames,
  titles and short excerpts from the project's authorized, current collections.
  These are reference material, not permission grants. Explicit allowed subjects,
  prohibited actions and tenant access checks still apply.
- Keyword retrieval ranks filenames alongside body text, including both original
  and separated forms such as `DIV10`, `DIV 10`, `DayService` and `Day Service`.
  Matching titles are considered even when generic body matches fill the result
  list. Matching word initials help find a candidate concept when an acronym
  appears only in the filename. This is a retrieval hint, not proof of a
  definition; the model's search rewrite can then use the documented concept.
- Long paragraph splitting preserves every character rather than discarding
  unmatched fragments. Decimal rates and multiline table rows survive indexing.
- Narrow project-overview questions use the project's public name, description
  and source readiness counts. This path does not disclose hidden instructions
  or handle additional requests appended to an overview question.
- Strict answers retain exact quotation checks and an independent evidence check.
  The evidence check judges individual sentences, so a correct amount cannot
  hide an unsupported approval requirement in the same paragraph. Missing,
  duplicate or low-confidence verdicts do not authorize a statement.
  Sentences from the same claim remain together: rejecting a qualification also
  removes its dependent payment or entitlement, preventing an unconditional
  statement from surviving by itself.
  A separate English-language check requires direct evidence for an approval
  requirement and distinguishes ordinary benefits, exceptions and negation.
  These pattern checks are deliberately limited; they do not establish general
  semantic correctness.
  A deterministic check also rejects numeric values absent from a claim's own
  quote and some unsupported acronym definitions. One bounded correction may
  remove or repair unsupported claims; it shares the existing inference budget.
  When a quotation already matches the original, correction receives that
  passage instead of unrelated document text. Unsupported claims are omitted.
  This is not a formal proof of factual accuracy. Units, relations and meaning
  still require model verification and human review where appropriate.
  Redundant model-written citation markers are removed before checking values;
  the application renders citations from the structured source reference.
- Missing models, incomplete model decisions, unavailable source context and
  sources awaiting indexing have distinct messages. An answer-verification
  failure no longer says the documents are missing or the question is outside
  the project.
- When valid quotations exist but every paraphrase fails semantic verification,
  Nexus shows up to two exact source passages with citations. This remains
  `needs_review`, explicitly says that a complete explanation was not verified,
  and never displays the rejected paraphrase. Current source ownership, version
  and indexing status are checked before either quotations or answers are shown.

## Deployment

Deploy the updated `main` build through Nexus. At first startup, a transactional,
one-time repair queues previously indexed originals for background reindexing.
It retains their IDs, versions, checksums and original bytes. Old passages are
withheld while a document is pending; the Knowledge view shows its status.
Existing pending work resumes through the durable job queue. Failed sources
still need their reported extraction problem addressed.

Wait until the project's documents are indexed, then ask the question again.
Re-uploading the original files or changing PC settings is unnecessary. Published
configuration and permissions are not modified by this repair.

## Evidence and limits

Validation uses disposable PostgreSQL, actual PDF extraction and indexing,
Microsoft Edge, and the local Qwen3 4B Instruct 2507 Q4_K_M model through
llama.cpp b12774 on the development PC. The model SHA-256 is
`3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`.

The private 19-document reproduction and generated private answers stay under
gitignored local storage. Public test fixtures use fictional company policies
and rates. No original company PDFs or extracted private text are included in
the repository's validation receipts.

Validation was incremental. Counts overlap and must not be added together:

| Check                                                                   | Result     | Timing relative to the changes                                                   |
| ----------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------- |
| Selected regression, 36 files                                           | 234 passed | Before the final statement-verification refinements                              |
| Source unit tests and real-model browser/API tests                      | 11 passed  | After statement verification and approval-evidence checks; before claim cohesion |
| All unit tests, 31 files                                                | 199 passed | Before the last claim-cohesion regression was added                              |
| Existing published specialist, Arabic scope and delegated task workflow | 1 passed   | Six other tests excluded by the test-name filter; before claim cohesion          |
| Source unit tests, including qualifier-loss and stale-excerpt cases     | 11 passed  | Final implementation                                                             |
| TypeScript validation and production build                              | Passed     | Final implementation                                                             |

The browser/API fixture covers the three reported question types, correct
division/service selection, citations, and refusals for prohibited actions,
mixed unrelated requests and instructions embedded in a source. This was a
selected regression, not a fresh run of every integration suite.

All 19 private PDFs indexed successfully. The service explanation returned a
supported subset of the schedule in **155.855 seconds** with four CPU threads;
the metadata overview reported 19 ready documents in **9 ms**. These successful
paths were unchanged by the subsequent excerpt fallback. The short term
question still exposed inconsistent model verification: the model rejected a
supported explanation because the acronym was not explicitly defined in the
body text. The final implementation can show exact cited source wording in this
case, with `needs_review` status, instead of blocking access to the evidence.
That is useful document retrieval, not a successful verified explanation.

These are individual observations, not throughput benchmarks or a speedup claim.
The answers cover part of the schedules, not every condition or tier. They did
not identify an internal discrepancy between listed rates. This is not complete
contract-analysis accuracy acceptance, and the short term question remains an
answer-quality limitation.

[Validation summary and source hashes](../benchmarks/results/2026-11-30-project-source-validation.json),
[selected regression](../benchmarks/results/2026-11-30-project-source-regression.json),
[browser/API observations](../benchmarks/results/2026-11-30-project-source-browser.json),
[statement audit](../benchmarks/results/2026-11-30-project-source-statement-audit.json),
[unit sweep](../benchmarks/results/2026-11-30-project-source-unit.json),
[final source regressions](../benchmarks/results/2026-11-30-project-source-cohesion-unit.json),
and [existing specialist compatibility](../benchmarks/results/2026-11-30-project-source-existing-specialist.json)
contain the public receipts. Private question timings and outcome categories are
reported without document text in the validation summary.

The committed implementation, `0df37bd`, also passed **62/62 local Nexus release
checks** against `G:\Smart Windows Server Platform`: clean installation/build,
database migrations, Studio assets, current-source published project access,
service restart, PostgreSQL backup and restore. The
[release receipt](../benchmarks/results/2026-11-30-project-source-release.json)
records the exact commit and each check. This used disposable local services;
production provisioning, gateway and service-account access were not exercised.

SERVER-OAH's deployed project configuration and model selection were not
inspected in this correction. Local results do not establish production
acceptance, general policy accuracy, model training quality or inference speedup.

Reproduce the public browser/API fixture after `npm run build`:

```text
node scripts/test-postgres.mjs tests/unit/project-scope.test.ts tests/integration/project-scope.browser.test.ts
```

Run real-model and training acceptance suites sequentially on memory-limited
machines. The normal host and job memory guards remain enabled.
