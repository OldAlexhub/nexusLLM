# Reproducing the workstation study

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

## Review without models

Work from the root of the archive or checkout. The scripts use Python 3.12 and packages in research/atlas/requirements.txt. For offline review, no model or GPU is needed. R with base stats, pdfLaTeX with geometry, lmodern, booktabs, graphicx, hyperref and xcolor, and python-docx support the full publication build. Word is needed only for an optional independent layout check. Make a working copy before regenerating tables.

~~~powershell
$env:OPENBLAS_NUM_THREADS='1'
python -B research/atlas/analysis/checks.py MOHAMEDGAD
python -B research/atlas/analysis/traces.py
python -B research/atlas/analysis/reduce.py MOHAMEDGAD
Rscript research/atlas/analysis/paired.R MOHAMEDGAD
python -B research/atlas/scripts/publish.py
~~~

The replay reads the archived Phase 1.5 route file and measured sector offsets. It validates all original small-pool LRU hits. Predictor CPU timings vary across runs. The publisher checks agreement, rebuilds workstation tables and figures and writes both manuscript formats and the briefing. It regenerates the text from scripts/publish.py. Edit that source for persistent manuscript revisions. The independent LaTeX file also compiles from its own directory. Bibliography entries use verified records.json, in the same order as sources.bib. Python and R calculate within-prompt paired statistics independently.

## Native rebuild

Use a separate Windows checkout at 36bb132b48e4ffd6c9fdfd2d4518a02c8b4afe17, dev/nvnm-phase-15. Overlay the archive on this clean checkout. It contains the application source changes and the Phase 1.5 adapter import correction. The complete Nexus repository, its ordinary dependencies and the pinned base toolchain remain prerequisites for native and application execution.

Prepare x64 MSVC C++17, Windows SDK, CMake and Ninja, Node with repository packages, R as desired, Python with the listed versions and the local b12774 gguf-py package. Follow docs/NVNM_REPRODUCIBILITY.md for the pinned .nxllm-dev/src/llama.cpp and .nxllm-dev/build/engine-msvc base. The worker uses the private lazy loader and AVX2 plus AVX-VNNI CPU plugin. The development integration additionally needs the repository's test PostgreSQL dependencies and its b12774 CPU server runtime. No executable or weights are distributed.

For fresh measurements use a clean study copy with the target host's existing result directory archived outside the working tree. Retain the bundled workstation snapshot when reproducing the PDF offline. Reusing a directory resumes compatible completed blocks. Different builds can generate different block names and must be analyzed in separate directories. Run the phase auditors from the complete checkout.

~~~powershell
python -B research/nvnm/validate.py
python -B research/nvnm/phase15/validate15.py
powershell.exe -NoProfile -File research/atlas/run-atlas.ps1 -Operation DryRun -ExpectedHost MOHAMEDGAD -StorageMiB 28672
~~~

The local SSD workspace defaults to %LOCALAPPDATA%\NexusResearch\nvnm. NVNM_ROOT can select an isolated SSD workspace. The controller checks reported machine name, CPU, model, RAM and SSD. A mismatch aborts. Only separately obtained and pinned local files are eligible. See [acquisition](manifests/ACQUISITION.md). Discovery checks the private models subfolder first, then .nxllm-dev/models. Under the approved workstation budget use the following command.

~~~powershell
powershell.exe -NoProfile -File research/atlas/run-atlas.ps1 -Operation Resume -ExpectedHost MOHAMEDGAD -StorageMiB 28672 -StageQwen
~~~

The server profile below uses the default 8 GiB storage allocation. Run only on the actual SERVER-OAH host. Without an independently available SSD Qwen3 copy and adequate authorized quota, its Qwen3 stage reports incomplete. For the same capacity arm, provision the matching files, select the authorized storage allocation and use -StageQwen there separately. The workstation approval is local.

~~~powershell
powershell.exe -NoProfile -File research/atlas/run-atlas.ps1 -Operation All -ExpectedHost SERVER-OAH
~~~

Use a single operation instead of All to isolate a stage. Inspect checks prerequisites. Audit covers the archives. Build produces the private runtime. DiscoverModels inventories and verifies inputs. Validate exercises negative cases and actual worker cancellation. AnalyzeTraces replays the preserved workstation study. Calibrate tests matched physical projection reads. Benchmark runs the paired cache study. Optimize runs the precision probe and full mapped control. TestCapacity, TestReuse, EvaluateIntelligence and TestIntegration use their named fixtures. Analyze writes host-specific results. GeneratePaper builds the workstation publication only. All and Resume dispatch the short sequence, bypass stored compatible native blocks and omit publication and long tests. Review failures.jsonl even if the command exits normally, since selective budget skips can occur within a stage.

~~~powershell
powershell.exe -NoProfile -File research/atlas/run-atlas.ps1 -Operation Endurance -Minutes 15 -ExpectedHost MOHAMEDGAD -StorageMiB 28672
~~~

The other selectable durations are 60, 240, 480 and 1440 minutes. These are real wall-clock profiles. A manual STOP file in the private lab interrupts the child controller. PAUSE blocks the next dispatch. Resume only after the owner has cleared a requested stop. Failures, partial groups and divergent endpoints remain separate from ordinary completed groups. Remove no user files. Interrupted model staging leaves a private .partial file that must be examined before retrying. This runner never overwrites a conflicting staged copy.

## Development integration

Run TestIntegration from a development checkout only. The script starts a disposable PostgreSQL fixture. No live credentials are required. The chat route checks NODE_ENV equal to test or development, NXLLM_ATLAS_ENABLED=1, NXLLM_ATLAS_MODEL_ID equal to the registered model ID, and a matching OLMoE SHA-256. NXLLM_ATLAS_MIB accepts 256, 512 or 1024. NXLLM_ATLAS_MODE accepts lru for mapped views, pipe for direct recency, decay for direct frequency and auto for the conservative decay selection. Auto does not tune the machine. The underlying lab must have sufficient storage quota for all staged files. Unset the feature flag to return to the standard worker. Generation uses a 2048-token context and greedy text only. The UI reads the aggregate snapshot through the existing owner-only NVNM endpoint. It launches no jobs.

~~~powershell
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test research/nvnm/studio.test.mjs
powershell.exe -NoProfile -File research/atlas/run-atlas.ps1 -Operation TestIntegration -ExpectedHost MOHAMEDGAD -StorageMiB 28672
~~~

## Archive integrity

scripts/archive.py builds a local allowlisted ZIP from the complete working tree and writes SHA256SUMS inside it. It omits model binaries, tools, private receipts outside the study, secrets, user messages, scratch state, cache directories and the ZIP itself. Extract the ZIP into a new folder and run python -B research/atlas/scripts/verify_archive.py from the extracted root. The checksum list detects accidental changes. Independent authorship verification is outside its scope.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
