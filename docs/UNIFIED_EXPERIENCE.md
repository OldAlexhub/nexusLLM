# Unified experience implementation and acceptance

Requested 29 November 2026 (America/New_York). Work remains on `main`.

This phase consolidates the existing product into AI Workspace, My Projects,
Automations, Skills & Integrations, and Administration. The inference engine,
installed models, existing data, tenant permissions and Nexus deployment contract
remain the foundation. A screen is not evidence that its workflow works.

The five-area navigation, continuous project builder, shared skill registry and
project management pages are implemented using the existing knowledge, coding,
training, evaluation, key and automation services. The new seven-test browser
acceptance suite passes against actual PostgreSQL, Edge, export workers, isolated
tests and CPU training/inference. See the evidence and limits below; live search
and SERVER-OAH deployment are not accepted by this local run.

## Using the unified workspace

Choose **Create AI Project**, then a purpose template. Review the suggested
instructions before creating it. The six steps keep the specialist, its collection
and published versions attached to one project. Twelve built-in templates and
private saved templates are available. Old projects can enable guided setup while
retaining conversations and repositories. Copies receive independent source
collections and do not inherit connection credentials.

Upload or drop documents in **Knowledge**. Indexing status, replacement, source
history and scoped search appear there. Knowledge collections retain the existing
workspace sharing permissions: project ownership does not make a collection
secret from other authorized knowledge users in that workspace. Use separate
client workspaces for confidential clients.

Keyword retrieval prefers matching body text/headings, then fills missing results
from matching document titles. An additive title index covers existing documents
without requiring re-upload. Current-version, expiry and tenant/collection filters
apply to both paths.

**Instructions** contains responsibilities, topic/action phrases, tone, format,
citations, refusal/escalation responses and research permission. As of 1 December
2026, built-in templates start with Helpful or General replies and no automatic
topic gate. **Use helpful settings** saves that behavior for an existing draft;
advanced restrictions remain optional and published versions change only when
republished. [Project settings and deletion](WORKSPACE_GUIDE.md#project-chat-and-testing)
describes the controls. Explicitly selected strict mode returns
approved current source excerpts or enabled skill results; it does not generate
additional policy claims. Topic controls match normalized phrases and common
override requests, not every possible paraphrase. Hybrid/general answers remain
fallible model outputs. Selecting `JSON` as the response format wraps deterministic
results as `{answer, citations, files}` and requests JSON output from inference.

**Model & Training** distinguishes retrieval from weight training. Existing reviewed
example preparation, held-out comparison, resource guards, checkpoints, candidate
approval and adapter selection are reused. Training evaluation stays inside the
project. Uploading a policy never silently trains or changes a model. Base-model
accuracy comparisons still run inference; deterministic calculators cannot inflate
model-routing scores.

**API** publishes the saved draft, displays a newly issued scoped secret once,
provides documentation and a live tester, and embeds key rotation/revocation.
**Settings & Versions** restores published configuration versions. Knowledge
replacement has its own source history; rolling back configuration does not rewind
the collection contents. **Activity & Usage** shows recorded calls and skill runs.
**Delete project** is available on project cards and in the project header. Its
confirmation explains which data is removed and retained. Removal is audited and
archives the linked assistant so the published API does not remain active after
the project disappears.

### Project controls validation — 1 December 2026

The correction passed **239/239 tests across 36 files** with no skips: all unit
tests, the existing real-engine HTTP suite, project chat layout, and the new
project-management browser workflow. TypeScript validation and production build
passed. The legacy six-step source-only builder/API workflow also passed as a
separate selected test; six unrelated cases were excluded by its name filter.

The browser used real PostgreSQL, Edge and Qwen2.5 0.5B CPU inference with a
fictional receipt policy. It reproduced a topic refusal, saved helpful settings,
retried in the same conversation and received the documented deadline. An
explicitly prohibited topic remained blocked. The final reply took 2.453 seconds
in that small functional fixture; this is not a performance comparison with the
larger model/document checks. Tests also cover cancel/confirm deletion, preserved
sources and conversations, disabled published access, ownership/CSRF/permission
checks, and rollback when audit persistence fails.

An earlier repeat exposed the model copying an old scope refusal despite a new
configuration. Studio now keeps those application-generated refusals visible but
excludes them from inference history; helpful-mode prompts omit inactive refusal
templates. The final regression includes this correction. No live SERVER-OAH
deployment was performed, and these workflow tests do not establish general
answer accuracy or completion of every project requirement.

[Raw regression](../benchmarks/results/2026-12-01-project-controls-regression.json),
[legacy builder check](../benchmarks/results/2026-12-01-project-controls-legacy-ui.json),
and [validation details, response and source hashes](../benchmarks/results/2026-12-01-project-controls-validation.json)
record the results.

## Shared skills and boundaries

The static application registry provides declarative schemas, permissions,
configuration requirements, execution limits and audit records. It runs in ordinary
chat, project playgrounds, published APIs and reviewed scheduled workflows. Clock,
unambiguous arithmetic, explicit research, spreadsheet analysis and export requests
have deterministic routing. **Skills and file creation** also exposes reviewed
manual inputs, including connector-specific fields. No uploaded executable plugins,
shell commands or arbitrary SQL are accepted.

| Capability | Implemented behavior and limits |
|---|---|
| Time/math | Actual server clock in a saved IANA time zone; date/calendar arithmetic, bounded expressions, unit conversions and descriptive statistics |
| Documents/data | Current conversation files; actual CSV/TSV/XLSX values, missing/duplicate counts, numeric statistics and escaped frequency charts. Plain decimal numeric parsing is explicit; formulas are never executed |
| Files | Actual local PDF, DOCX, XLSX, CSV, PPTX, Markdown, text, JSON and code artifacts; owner/key isolation, 10 MiB per file and 100 MiB owner quota. Code files are downloads, not execution |
| Knowledge/memory | Configured collections and authorized memory scopes; shared memory changes require review; archived facts and existing consolidation workflows remain available |
| Research | Configured SearXNG search or bounded public HTTPS pages with source URLs, retrieval timestamps and snippet/page distinction |
| Coding | Imported private/project repositories, reviewed patches, existing bounded JS/TS tests and Git publication workflow; no terminal or general project environment |
| Connections | Selected existing REST GET, approved MCP read tools, scoped PostgreSQL lookups and bounded selected-specialist delegation |
| Communication | Local-model drafts; no message sending |
| Automation | Durable reviewed direct-skill schedules and existing bounded model-planned workflows. External scheduled queries must be explicitly reviewed |
| Reminders | Owner-private in-app reminders, reviewed creation, due display and dismissal. No email, push or desktop notifications |
| Administration | Measured model/runtime diagnostics and the existing reviewed configuration/tuning assistant |

OCR, image understanding, speech recognition/synthesis and Python/R execution are
explicitly unavailable. Strict projects cannot turn on arbitrary model generation
by selecting a drafting tool. API callers cannot borrow the specialist author's
personal files or memories, or use interactive administrative/reminder operations.
Generated API files require the exact issuing API key; rotation revokes access with
the old key. Source excerpts and deterministic tools use zero model tokens; skills
that actually invoke inference retain its reported usage and model identity.

## Web research setup and evidence

In **Skills & Integrations**, set a SearXNG `/search` endpoint, test it, save it and
enable research for ordinary chat or the specific project. The test sends only the
public query shown in the interface. Search JSON must be enabled in the provider's
[search formats](https://docs.searxng.org/admin/settings/settings_search.html), as
described in its [API documentation](https://docs.searxng.org/dev/search_api.html).

The reviewed private-provider exception accepts only a fixed loopback/RFC1918 IP.
It never permits private result-page access. Public DNS is checked and pinned;
redirects, credentials in URLs, metadata addresses and oversized responses are
refused. Web content is parsed in a bounded worker, not executed or promoted to
system instructions. The app never appends conversation history, memory or company
documents to a query. Users must still review the explicit query itself.

Actual public-page reading succeeded against the two official SearXNG documentation
pages above, including extraction, source URLs and timestamps. Four inspected
public search instances returned HTTP 429; the recorded application trial also
returned 429. No successful search or current-fact answer is claimed. This PC has
neither Docker nor an installed WSL distribution, and no approved working SearXNG
provider is configured for SERVER-OAH. That external service prerequisite remains
open; application and other acceptance work continued.

## Studio 2.0 follow-up (30 November)

The public-provider failure below is historical. Studio now installs and manages
a pinned Windows SearXNG instance locally; live search and cited current-information
answers have run successfully. Python/R, OCR, speech, vision and semantic specialists
are covered in [the Studio 2.0 acceptance record](STUDIO_2_ACCEPTANCE.md) and
[browser guide](STUDIO_2_GUIDE.md). Production installation remains separate.

## Reproduction and validation

`node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/practical-skills.mjs`
uses a disposable PostgreSQL database, synthetic CSV data and actual export workers.
Set `NXLLM_BENCH_SEARXNG_URL` to an authorized working endpoint for a search rerun.
The [raw trial](../benchmarks/results/2026-11-30T04-29-17-253Z-practical-skills.json)
retains exact inputs, computed values, timings, file byte counts/checksums and web
success/failure. Web excerpt hashes and short previews preserve provenance without
republishing complete pages. This is one application trial, not a latency guarantee.

The browser suite `tests/integration/unified-projects.browser.test.ts` exercises the
builder, source replacement, API boundaries/tenant isolation, keys, rollback,
clock/calculations, actual CSV/chart/PDF, scheduled execution, embedded coding,
reviewed document-derived training and reopening all services against persisted
PostgreSQL state. It writes screenshots and structured evidence under `.nxllm-dev`.
Separate existing suites cover real CPU inference, training recovery, MCP/TLS,
PostgreSQL lookups, remote Git transport and safe test execution.

### Requested workflows

| Workflow | Evidence and remaining limits |
|---|---|
| 1. Company specialist | Browser creates a policy project, uploads and indexes a source, configures restrictions, checks cited answers and publishes from the six-step builder |
| 2. Scoped API | Browser API tester and HTTP calls verify policy answers, citations, refusals, key rotation/revocation and cross-tenant denial |
| 3. Everyday assistance/research | Browser clock and arithmetic execute without inference; actual public-page extraction succeeds. **Live SearXNG search remains blocked by provider HTTP 429** |
| 4. Spreadsheet/report | Browser uploads a real CSV, computes four rows and sum 40, displays an SVG chart and downloads an actual PDF. Separate export checks round-trip DOCX/XLSX/CSV/PPTX |
| 5. Coding | Browser imports a ZIP into a managed software project, runs a failing isolated test, reviews a fix and passes revision 2. Real Git and controlled GitHub transport regressions cover publication separately; this new browser run does not publish to a live remote |
| 6. Automation | Browser saves a reviewed deterministic skill schedule, runs it to obtain 391 and pauses it; PostgreSQL retains the workflow |
| 7. Training | Browser reviews six examples from source version 2, trains five actual CPU steps, compares base/candidate answers, approves and publishes the adapter inside the project. Both score **3/4**, with no measured improvement or regression in this fixture |
| 8. Versions/permissions/keys | Browser replaces source version 1 with 2, publishes configuration versions, restores version 1, saves a template, rotates/revokes scoped keys and reloads persisted state; tenant/private-owner denial is tested separately |
| 9. Restart/redeploy | Browser shuts down the application context and reopens new services/database pool on persisted state; projects, current sources, files, paused schedules and revoked keys survive. Clean-release rehearsal is recorded separately; actual production redeployment remains owner acceptance |

Desktop and 390-pixel mobile screenshots are inspected. Browser assertions cover
navigation, named input controls, disabled actions, loading completion, empty
states and error recovery. This is not an exhaustive accessibility certification
or a guarantee across every viewport, browser and assistive technology.

The full regression run passes **229/229 tests across 39 files** with no skipped
tests. The production build includes successful TypeScript checking; `npm audit`
reports zero known vulnerabilities. Additional browser assertions exercise reviewed
reminder creation/cancellation and generated integration documentation. Raw browser
and final validation receipts are published with this change:
[browser results](../benchmarks/results/2026-11-30-unified-browser.json),
[validation results](../benchmarks/results/2026-11-30-unified-validation.json).
The expanded [clean-release rehearsal](../benchmarks/results/2026-11-30-unified-release.json)
passes **62/62** checks against application source `5ea8459`. It performs clean
installation/build, Nexus-detected migrations, compiled project publication and
scoped source answers, actual PDF worker generation, restart/lease takeover and
real PostgreSQL dump/restore. Restored projects, source citations, API access,
byte-identical private PDFs, time-zone settings and reminders are checked alongside
the existing coding, memory, connector and resource-configuration checks.

The extended compiled-release rehearsal initially passed 20 checks and failed its
policy-answer check: the topic appeared in the document title but only a plural
form appeared in the body. The [initial result](../benchmarks/results/2026-11-30-unified-release-initial.json)
is retained. Title retrieval was added and the same release assertion now passes.

Local acceptance never proves live SERVER-OAH deployment, production
backups, general model quality, a total-memory controller or a novel inference
speedup. Those earlier research/production items remain in the acceptance matrix.
