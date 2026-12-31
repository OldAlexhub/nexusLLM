# Reproducing Phase 1 on Windows

Use a local checkout with the existing Node dependencies, Git, 64-bit Python 3.11+ with psutil and NumPy (see research/nvnm/requirements.txt), the VS 2026 Build Tools C++ workload including CMake and Ninja, and the pinned local llama.cpp b12774 source. The tested directory is .nxllm-dev/src/llama.cpp at 171527522610996f5f0acf12334e185156ca8f44. The ordinary Release DLLs and import libraries are expected in .nxllm-dev/build/engine-msvc. Do not replace an existing production build. On an empty research checkout with the pinned source already present, use scripts/engine/build-engine.cmd to create that missing baseline.

On SERVER-OAH, use a separate research checkout of dev/nvnm-phase-1. Run from the repository root in PowerShell. Choose a private NVMe folder and a local folder containing the exact two GGUFs listed below. The script checks prerequisites, prepares the isolated lazy build if missing, compiles the research tools, inventories the host, calibrates, runs bounded trials, reports and checks fidelity.

```powershell
.\research\nvnm\run.ps1 -Models 'D:\Models'
```

For a smaller dense-only run add `-Model dense`. Preview with `-DryRun`. An execution-policy restriction should be handled according to local policy. No elevation or system changes are required by the runner. Set NVNM_ROOT before running to choose another lab. The default is under LOCALAPPDATA. Allow space for both models, native build products and verification streams while preserving the disk margin. Scratch budgets cover the isolated root. Use a fresh root on a different host.

| Local file | SHA-256 |
|---|---|
| qwen2.5-0.5b-instruct-q4_k_m.gguf | 74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db |
| olmoe-1b-7b-0924-instruct-q4_k_m.gguf | 8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f |

## Individual steps

```powershell
$env:NVNM_ROOT = Join-Path $env:LOCALAPPDATA 'NexusResearch\nvnm'
npm.cmd run nvnm:inspect
npm.cmd run nvnm:build
npm.cmd run nvnm:calibrate -- --trials 5
npm.cmd run nvnm:benchmark -- --dry-run
npm.cmd run nvnm:benchmark -- --trials 5 --wait 55
npm.cmd run nvnm:extended -- --wait 10 --duration 540
npm.cmd run nvnm:quality -- --wait 10 --duration 390
npm.cmd run nvnm:retry -- --wait 16 --duration 365
python -B research/nvnm/responsiveness.py
python -B research/nvnm/followup.py
python -B research/nvnm/followup.py --idle
npm.cmd run nvnm:report
npm.cmd run nvnm:verify
```

The selective commands nvnm:memory, nvnm:storage, nvnm:baseline, nvnm:paging, nvnm:stream, nvnm:managed, nvnm:async and nvnm:hybrid operate on the same prepared lab. For example `npm.cmd run nvnm:benchmark -- --model dense --modes ADE --cache 128 --tokens 32 --trials 5 --folder repeat`. The --stage argument stages a named local model. Separate campaigns using --folder. The main comparison works best in one invocation with all selected models so signatures match. Read results in NVNM_ROOT/phase1/report. A fresh binary hash is a new cohort. Never merge results of different hosts or code versions for publication. A passed verification only covers completed comparable records. Check refusals, attempted and completed groups separately.

```powershell
python -B research/nvnm/audit.py
python -B research/nvnm/validate.py
python -B research/nvnm/test_nvnm.py
node --import tsx --test research/nvnm/studio.test.mjs
node research/nvnm/studio.browser.mjs
npm.cmd run build
```

The follow-up uses a separate 512-context group for the 32-token OLMoE trials after pressure interrupted the 2048-context set. It retries missing primary, quality, control and sustained trials with longer admission waits. The appendix can be regenerated with `python -B research/nvnm/tables.py` from a published study. The offline validation script checks coalesced raw records against summaries without requiring model files.

The native correctness test runs before calibration. The CLI test and campaign share a Windows lock, so run separately. The browser test uses an isolated headless Edge profile and the exported study. Regenerate the assessment definition for inspection using `node --import tsx research/nvnm/cases.mjs`. The checked-in cases remain frozen.

## Research UI

Open Workspace tools → Nexus Virtual Neural Memory as an owner in a Studio build of this branch. The default is read-only. To use a local worker, launch a private research instance from the repository root with the absolute NVNM_ROOT and NXLLM_NVNM_ENABLED=1 in that process environment, after preparing the dense model. Leave production settings alone. The fixed local comparison uses A, D and E on one 32-token request each. It has a separate timestamped output directory and updates the last local study. No HTTP-provided executable, model path, prompt, flags or credentials are accepted. The public surface cannot start, pause or cancel a run. Export contains the displayed summary. Native measurements remain on the research machine.

The published study includes raw.json.gz (JSON, including per-request measurement series and pilot runs), calibration.json, study.json, trials.csv, simulation.csv, throughput.svg and prior.json. Trace input is versioned separately under benchmarks/fixtures/olmoe-e2v3. Large NXLG files are retained only as local references. The historical cross-check is optional and requires the old upstream.nxlg in .nxllm-dev/stream-validation.
