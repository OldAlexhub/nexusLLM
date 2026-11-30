# Studio 2.0 acceptance — 30 November 2026

This records development-workstation measurements, not SERVER-OAH acceptance.
The [browser guide](STUDIO_2_GUIDE.md) covers normal operation. Original inference,
training, memory and agent research results remain in [the benchmark report](BENCHMARK_REPORT.md).

All seven Studio 2 browser/API workflows passed in the final run: generated cited
live research; AI-generated Python and R spreadsheet analysis with checked file
contents; authorized database analysis; image/English-Arabic scan processing;
microphone capture, local transcription, chat and speech playback; specialist
creation, published API and delegated scope enforcement; and application restart
with retained sessions, private files and settings. These use actual local models,
runtimes and a disposable PostgreSQL database. The seven tests took 500.740 seconds.
[Browser receipt](../benchmarks/results/2026-11-30-studio2-browser.json).
An additional actual-browser check verified mobile menu navigation and the chat
composer at 390 pixels, waiting for navigation animations before taking the image.
[Mobile receipt](../benchmarks/results/2026-11-30-studio2-mobile.json).

The complete regression passed **241/241 tests in 41 files, with no skips**, in
1017.67 seconds. Type checking and the production build passed. The retained
[full regression report](../benchmarks/results/2026-11-30-studio2-regression.json)
and [validation record](../benchmarks/results/2026-11-30-studio2-validation.json)
identify the checks; the separate runtime advisory finding below remains open.

The clean compiled application at commit `2aa63d8` passed **72/72 release checks**:
Nexus environment injection, migrations, authentication, private files, overlapping
release leadership, forced restart and actual PostgreSQL dump/restore into a separate
database. Both compiled Python and R executed before and after restoration; saved
analysis downloads remained byte-identical and rejected anonymous access. The
rehearsal harness reuses only the verified science installation, with a recorded
harness hash. This is a local lifecycle test, not a deployment on SERVER-OAH.
[Release receipt](../benchmarks/results/2026-11-30-studio2-release.json).

## Actual capabilities and measured limits

| Area                  | Evidence                                                                                                                                                                                                            | Limits                                                                                                                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Research              | A locally hosted, loopback SearXNG instance performs live searches, opens available public pages, and supplies citations. Actual Artemis news and New York weather questions produced source-backed summaries.      | Public provider availability varies. Retrieval dates are not publication dates. Inaccessible pages remain snippets. Exact quotation checks do not prove every interpretation correct.                                                                                                      |
| Python/R libraries    | A 32-row synthetic dataset produced 30 cleaned rows, one duplicate and one missing value. Python's eight-row held-out regression MSE was 0.0098753; R's fitted slope was 2.00089. Both returned reports and charts. | Fixed-library benchmark, separate from AI code generation. This is a synthetic regression/extrapolation fixture, not real forecasting accuracy. R provides base/stats/graphics packages and PDF plots.                                                                                     |
| Database analysis     | Actual restricted PostgreSQL lookup supplied company A's two rows, totaling 23; company B's 42 and the secret column were excluded. Unauthenticated result download returned 401.                                   | Only configured, approved read lookups. Credentials never enter Python/R.                                                                                                                                                                                                                  |
| OCR                   | English and Arabic text and invoice amount 125.50 were recognized from a generated image and raster PDF; reported OCR confidence 94.                                                                                | One clean synthetic bilingual document, not an OCR accuracy dataset.                                                                                                                                                                                                                       |
| Voice                 | Real local Whisper transcription, chat inference and Piper speech run through browser microphone capture and an audio player.                                                                                       | Test microphone uses a synthetic WAV fixture. English synthesis only; the latest direct transcription misheard “Hello” as “Allow.” Arabic transcription is not acceptance-tested.                                                                                                          |
| Vision                | CPU and optional Vulkan both executed SmolVLM 500M; CPU 2.655 s / 609 MB peak job commitment, Vulkan 10.003 s / 1,267 MB on an RTX 5080.                                                                            | Single shared-host measurements, no GPU speedup claim. Both answered “Red and blue” but omitted the requested shapes. A longer browser answer also contained contradictory spatial descriptions.                                                                                           |
| Semantic restrictions | Actual local Qwen3 4B classifies meaning, audits scope, retrieves current authorized policies, checks exact quotes and verifies claims. Published API and delegated workflows share application restrictions.       | Held-out classification: **10/11**, including all six prohibited requests rejected. One legitimate question about exception authority was falsely refused; only two of three requested grounded answers were delivered. Confidence values are model reports, not calibrated probabilities. |

Raw receipts: [live research](../benchmarks/results/2026-11-30-studio2-research.json),
[data science](../benchmarks/results/2026-11-30-studio2-data-science.json),
[CPU media](../benchmarks/results/2026-11-30-studio2-media.json),
[Vulkan media](../benchmarks/results/2026-11-30-studio2-media-vulkan.json),
[held-out semantic results](../benchmarks/results/2026-11-30-studio2-semantic-heldout.json).
Full third-party webpages are retained only locally; published receipts contain
source URLs, excerpt hashes and short previews. Synthetic inputs and executable
benchmark scripts are checked in under `benchmarks/studio2`.

The development scope set passed 10/10 classifications and three grounded answers.
Five additional checks passed: a contextual follow-up, missing policy information,
conflicting current policies, expired sources and a document containing instruction
overrides. The poisoned-document case refused at scope validation, so it does not
prove the downstream evidence verifier alone resists that injection.
[Development set](../benchmarks/results/2026-11-30-studio2-semantic.json),
[grounding/context cases](../benchmarks/results/2026-11-30-studio2-semantic-grounding.json).

## Security findings

Actual Python and R attempts to read/write arbitrary host files, access networking,
spawn processes, use FFI, import host filesystem modules and read application secrets
were blocked. R's JavaScript bridge was tested too. Worker privilege escalation
failed closed; a deliberately infinite loop was terminated at the 10-second test
limit. A 2 GB allocation failed with `MemoryError`; peak job commitment in that
trial was 651 MB. Normal execution allows 60 seconds and 1.5 GiB per attempt, with
a 1 GiB Wasm linear-memory ceiling and a 25% machine CPU cap.

An earlier development test exposed 2.75 GB peak commitment despite a job-only
memory limit. The runner now applies both process and job limits, and the Wasm/JS
memory ceilings are explicit. The final [sandbox receipt](../benchmarks/results/2026-11-30-studio2-security.json)
records the real negative tests; these are not a general sandbox certification.

The npm audit reported zero known vulnerabilities. The separate optional-runtime
OSV scan covers 62 package/version entries and **does not pass cleanly**: upstream
Pyodide 314.0.8 still includes Pillow 12.2.0 with matching advisory records.
The initial older Pyodide bundle also exposed a fontTools advisory; updating the
pinned runtime removed that finding. Pillow is used only inside the fresh,
restricted Wasm science process, with normalized CSV input, no shared tenant state
or application credentials, and no host filesystem/network/process permissions.
Those controls contain the intended execution scope; they do not fix Pillow.
An upstream compatible patched Wasm package and another validation run remain open.
[Final scan](../benchmarks/results/2026-11-30-studio2-advisories.json),
[initial scan](../benchmarks/results/2026-11-30-studio2-advisories-initial.json),
[upstream package example](https://osv.dev/vulnerability/GHSA-vx6w-vv9f-6gvg).

## Failures retained during development

Earlier browser runs exposed wrong R routing, selection of an older image for OCR,
a missing voice player, a runtime-junction permission mismatch, unavailable R graphics,
an incorrect R export and double-escaped Python code. These were corrected without
removing the download/content assertions. The initial full regression retained
238 passing tests and two dependent failures (spreadsheet analysis and its restart
check). A focused retest then passed actual Python and R generation and downloads.
Earlier evidence remains in the published browser receipts.

The first expanded release rehearsal stopped at 25/26 checks because its shared
runtime path exposed an existing GPU training installation, while the original
clean-install assertion correctly expected training to be absent. The fixture now
reuses only pinned science assets through a temporary junction; every other runtime
directory remains disposable, and the original training assertion is preserved.
The junction is unlinked before temporary-directory cleanup.
[Retained rehearsal failure](../benchmarks/results/2026-11-30-studio2-release-initial.json).

## Reproduction

Install pinned optional capabilities in Studio and import the verified Qwen3 4B
GGUF used by the existing local acceptance tests. The media script creates the
synthetic image, scan and audio fixtures required by the browser suite.

```powershell
npm run build
node --import tsx benchmarks/studio2/media.mjs
node --import tsx benchmarks/studio2/media.mjs --vulkan
node --import tsx benchmarks/studio2/data-science.mjs
node --import tsx benchmarks/studio2/security.mjs
node benchmarks/studio2/advisories.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/studio2/research.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/studio2/semantic.mjs
node scripts/test-postgres.mjs --script --import tsx benchmarks/studio2/semantic.mjs --heldout
node scripts/test-postgres.mjs --script --import tsx benchmarks/studio2/semantic.mjs --grounding
npm test
node scripts/test-postgres.mjs --script --import tsx benchmarks/studio2/mobile.mjs
```

For a committed release, run `npm run nexus:simulate -- --commit HEAD --studio-runtimes .nxllm-dev/runtime` to include actual compiled Python/R execution and restored private result files. The runtime path reuses verified installations; the application database and release storage remain disposable.

The advisory and held-out commands intentionally return nonzero when their
recorded acceptance criteria fail. Do not turn those exits into passing scores.
The held-out questions were recorded before their first run and were not used to
tune the classifier after that result. Repeated development cases are not held out.

SERVER-OAH's public HTTPS Studio and health endpoint returned 200, the anonymous
model API returned 401, and HSTS was present on 30 November. Privileged access for
new-release deployment, optional-runtime installation and production backup/restore
was unavailable. [Exact owner steps](DEPLOYMENT_GUIDE.md#studio-20-deployment-additions)
remain required. No new production deployment is claimed here.
[Public endpoint probe](../benchmarks/results/2026-11-30-studio2-production-probe.json).
