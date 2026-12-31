# NVNM Phase 1.5 status

Research branch dev/nvnm-phase-15, predecessor 265797b. Production unchanged. [Baseline audit](NVNM_PHASE_15_BASELINE.md) complete. Native CPU lab built and exercised on MOHAMEDGAD. [Results](NVNM_PHASE_15_RESULTS.md) and [acceptance](NVNM_PHASE_15_ACCEPTANCE.md) distinguish the established findings from unresolved hardware gates. No Phase 2 or production integration.

## Start and resume

[Server prerequisites and one-command run](NVNM_SERVER_OAH_VALIDATION.md) apply to an isolated Windows checkout. Omit -Server on a workstation. The default root is %LOCALAPPDATA%\NexusResearch\nvnm. Under it, phase15-tools contains disposable binaries, and phase15\HOST contains host-specific observations and a report. Preserve Phase 1 in its original directories.

~~~powershell
npm run nvnm15:inspect
npm run nvnm15:all -- --dry-run
npm run nvnm15:build
npm run nvnm15:microbench -- --calibration both
npm run nvnm15:baseline
npm run nvnm15:optimize
npm run nvnm15:verify
npm run nvnm15:benchmark -- --trials 5
npm run nvnm15:capacity
npm run nvnm15:probe
npm run nvnm15:report
python -B research/nvnm/phase15/validate15.py
~~~

The last command checks the committed evidence on any machine with Python 3.11+. To validate a local study pass the path of its report folder. Use npm run nvnm15:all instead of the individual steps for the full staged matrix, including profile, repeated cache limits and a 32-token request. The PostgreSQL probe is optional and separate. Run nvnm15:extended for additional prompts and generation lengths through 1,024 only when safe. The scheduler window applies to new admissions. Resume repeats missing trials. Reference artifacts contain all token IDs and full-vocabulary logits on the lab host. The export contains token IDs, routes, full-stream digests and numerical comparisons, excluding large reference blobs, model data and the private pack.

~~~powershell
npm run nvnm15:benchmark -- --modes CELM --budgets 256 --lengths 32 128 --threads 4 --trials 1
npm run nvnm15:benchmark -- --model dense --modes ABDEF --trials 5
npm run nvnm15:benchmark -- --policy pipe --depth 3 --trials 5
python -B research/nvnm/phase15/runner.py profile
python -B research/nvnm/phase15/runner.py scale
python -B research/nvnm/phase15/runner.py cache-confirm
~~~

Unmodified controls use the previous CLI. A and B are mapped and private. C uses the Nexus streamer. D, E and F are the demand, asynchronous and adaptive managers. I uses bound transient slots with staged reads. G retains them. H loads directly. J groups protection. K overlaps projection reads with graph execution. L maps views. M is the selected three-lane pipeline. N reads the partial pack. Only A/B/D/E/F are applicable to the dense model. M policy overrides are lru, group, pipe, transient, bounce, buffered and verify. These are discrete supported paths. Simultaneous grouping and early projection dispatch are incompatible. Specifying custom settings creates a separate custom group.

## Evidence and review

Open Studio's owner-only NVNM view and select Phase 1.5 · Archive. Local reports appear only on opted-in private research hosts with NVNM_ROOT set. The existing Phase 1 controls do not run the experimental backend. Exports include failed attempts and excluded numerical divergences. The UI displays measured results only.

For a fresh checkout, validate the baseline with python -B research/nvnm/validate.py. Use node --import tsx --test research/nvnm/studio.test.mjs and node research/nvnm/studio.browser.mjs for the owner route and desktop/mobile component. Check npm run build. Before any repeat inspect STOP, PAUSE, free disk and memory admission, the actual device and model SHA-256, engine revision, compiler, runtime DLL fingerprints and readiness of the separate loader. Preserve failures and republish only reviewed, path-scrubbed report files.

Outstanding gates are the physical SERVER-OAH campaign, an admitted sparse upstream reference, genuinely oversized weights, and longer stable-pressure trials. See [capacity](NVNM_PHYSICAL_CAPACITY.md) and the [roadmap](NVNM_RESEARCH_ROADMAP.md).
