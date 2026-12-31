# Intelligence Laboratory

## Run locally

1. Use Node 24.22.2 and PostgreSQL 18 binaries for the tested setup. An existing NEXUS installation can keep its model directory. Follow the [developer setup](../README.md#develop) for a new checkout.
2. From the repository root run `npm ci`, `npm run build` and `npm run dev`. In Windows PowerShell use `npm.cmd` if script execution is restricted. Development uses a local database. The application applies pending migrations at startup. Back up the database before upgrading a persistent installation.
3. Open [local Studio](http://127.0.0.1:8787/#Intelligence%20Laboratory). Complete initial setup with the locally printed setup code, or sign in to your workspace. The laboratory requires `training.manage`. Platform administrators and workspace client administrators have this permission. Results and custom packs belong to their creator within that tenant.
4. In **Model Manager** install the local inference runtime and import or install a chat GGUF. Enable it. Return through **Workspace tools → Intelligence Laboratory**.
5. Choose **Run Evaluation → Quick Check**. Select an enabled model and choose **Start evaluation**. Keep the server running. Closing the Studio tab is safe. A completed job can contain failed or unscored observations.
6. Use **Evaluation History** to reopen a run. Select any category to see responses and scores. Expand **Definition and all attempts** for the exact evidence. The run export includes references and possibly private context. Store it like a private dataset.

![Real Quick Check in Studio](../benchmarks/results/phase1-overview.png)

## Plan a comparison

![Configuration in Studio](../benchmarks/results/phase1-configure.png)

Add up to eight labeled targets. Each target finishes before the next starts. An idle model may stay warm if memory allows. Compare quantizations by importing separate GGUF files. Choose a matching trained candidate or approved adapter on its base model. Files need a registered and verifiable SHA-256. Reimport a changed model and create a new run.

- **Raw** sends one user message containing only the supplied evidence and prompt, with an optional confidence output contract. No additional memory, project, research or skill calls.
- **Assisted** can append a support passage and explicitly enable the local calculator and time skills. NEXUS can return a direct skill answer. Otherwise it calls the model with the supplied input. A tool-selection benchmark verifies proposed calls separately after generation in every mode.
- **System** resolves the existing workspace route once or freezes a selected specialist draft. It uses the application’s policy and direct skill path, followed when needed by ordinary chat preparation, knowledge search and authorized memory. General workspace personal memory is opt-in. A specialist can use shared agent memory. Customer records and write-capable integrations are excluded. Read-only evaluation restricts skill execution to local time and calculation plus allowed project source answering. No live web, background actions or conversation writes. A system score includes application decisions and refusals. Model settings only apply to generated answers. Direct skills have separate trace fields.

Enter context length to request a specific worker context. Unsupported sizes fail admission. Output limits can be smaller in system mode due to project or profile restrictions. Compare actual settings in the execution trace. A worker cap controls estimated worker admission in MiB. It does not limit host RAM consumption. The normal engine memory reserve always applies. One active evaluation per workspace user is shared with legacy Evaluation. A laboratory job runs one to four concurrent cases within a target. Chat priority waits between cases while workers have a queue or all slots are occupied. It cannot preempt a response already streaming.

**Settings** saves local defaults in this browser. Each run freezes its own copy. Time estimates use the most recent matching execution times and assume serial throughput. System routing, context, concurrent requests and warm starts can change duration. The case deadline includes admission, generation and verification. A run override can shorten that deadline.

## Interruptions and inspection

Pause prevents new observations from being committed and cancels the active job. Resume queues unfinished case/trial pairs. An unfinished stream may run again. Cancel ends a run with its completed observations intact. Retry reruns all failed cases across the run, including quality failures, with the same seed. Successful and pending-review results are skipped. A separate attempt is retained. Failed jobs can resume unfinished work. Jobs normally recover interrupted runs on leader acquisition. After five scheduler attempts an interrupted job needs explicit resume.

The comparison table uses latest attempts. Paired change uses only matched first attempts. Select a different target or a past run for the baseline. The trend groups whole runs by model fingerprint, adapter, mode and profile. Filters can narrow the history. Compare like configurations and check the frozen definitions before interpreting a trend. See [metric definitions](EVALUATION_METHODOLOGY.md).

**Weakness Analysis** exports ranked hypotheses with case IDs for inspection. It never starts training. The legacy Evaluation page, training approval comparisons and routing use their existing schemas and thresholds. No laboratory score changes the selected model.

## Packs and API

In **Benchmark Library** select a pack, filter it, check individual cases if desired and choose **Run selection**. The same filters are available in Custom. Select **New case** to start from an editable example. Import a JSON array or JSONL file to create a pack. Copy a built-in example with a fresh ID before editing. Existing packs support additional cases, edits, archival, restoration and export by revision. See the [case format](BENCHMARK_LIBRARY.md).

Studio uses the authenticated `/api/studio/evaluation/lab` routes. GET the root for inventory, `/packs/:id` for definitions, `/runs` for history and `/runs/:id` for frozen detail. POST `/packs` with name, text, format and optional previous revision ID. POST `/runs` with the [protocol](../apps/server/src/modules/evaluation/protocol.ts). POST `/runs/:id/state` with an action of pause, resume, cancel or retry. POST `/runs/:id/review` with target, index, trial, attempt, score and note. Writes require the Studio CSRF header. General model API keys do not grant access.
