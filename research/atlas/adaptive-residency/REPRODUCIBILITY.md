# Reproduction on SERVER-OAH

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

## Inputs and working tree

Use the existing local branch research/atlas-adaptive-server-oah in the isolated checkout or clone [the public repository](https://github.com/OldAlexhub/nexusLLM/tree/6c14d5c8da4a238d4256c792ef77fb02d19203cb) into work/source at revision 6c14d5c8da4a238d4256c792ef77fb02d19203cb. The supplied directory belongs under research/atlas/adaptive-residency. Keep the completed package immutable. Start a new campaign in a fresh copy with a new raw directory and ledger. The baseline resume function recognizes completed tags. Do not mix old receipts into a new comparison. No production checkout, database, service, GPU, remote machine or cloud inference is required.

Use the official [Qwen Q4_K_M file](https://huggingface.co/Qwen/Qwen3-30B-A3B-GGUF/blob/main/Qwen3-30B-A3B-Q4_K_M.gguf) at work/model.gguf. The expected file size is 18,556,685,824 bytes. SHA-256 is 0d003f6662faee786ed5da3e31b29c978de5ae5d275c8794c606a7f3c01aa8f5. Tensor payload is 18,550,716,416 bytes. The optional OLMoE isolation test used the existing C drive model specified by the pinned NVNM inventory. No weights are in this distribution.

Use [llama.cpp b12774](https://github.com/ggml-org/llama.cpp/tree/171527522610996f5f0acf12334e185156ca8f44) at work/source/.nxllm-dev/src/llama.cpp. The adapter checks both CPU source hashes. Use a checkout retaining upstream LF endings. Portable MinGit 2.56.1.2 is unpacked directly under work. The compiler is the x86-64 UCRT [LLVM-MinGW 20261215 distribution](https://github.com/mstorsjo/llvm-mingw/releases/tag/20261215) under work/llvm-mingw-20261215-ucrt-x86_64. The archived build used MSVC and a different machine.

Place Python 3.12.10 embeddable x64 under work/py. Extract the Windows x64 wheels for psutil 7.2.2, CMake 3.31.6 and Ninja 1.13.2 to that folder, retaining their data and scripts subfolders. No global installation is needed. Windows must expose PhysicalDrive0 counters to Python. Inventory the system again before any new campaign. Confirm that C still belongs to healthy disk 0, verify hardware identity and refresh environment.json. The benchmark independently checks the hostname, file identity, ISA, build hashes, available memory, commit headroom, free space and live counters. The laboratory STOP or PAUSE file halts a trial. The native binaries are internal components. Always use the Python supervisor for measurements.

## Commands

From work/source in PowerShell, set the interpreter and directory. Stop on errors. These commands describe distinct stages, not an instruction to spend the whole I/O allowance again.

~~~powershell
$python = '..\py\python.exe'
$r = 'research/atlas/adaptive-residency'
& $python -B -X utf8 "$r/audit.py"
& $python -B -X utf8 "$r/test_safety.py"
& $python -B -X utf8 "$r/compile_atlas.py"
& $python -B -X utf8 "$r/stock.py"
& $python -B -X utf8 "$r/bench.py" check
& $python -B -X utf8 "$r/baseline.py"
& $python -B -X utf8 "$r/bench.py" screen
& $python -B -X utf8 "$r/screen.py" ablate
& $python -B -X utf8 "$r/screen.py" size
& $python -B -X utf8 "$r/adaptive.py"
& $python -B -X utf8 "$r/campaign_server.py" policy
& $python -B -X utf8 "$r/campaign_server.py" combined
& $python -B -X utf8 "$r/campaign_server.py" holdout
& $python -B -X utf8 "$r/sustain.py" endurance
& $python -B -X utf8 "$r/sustain.py" bounded
& $python -B -X utf8 "$r/sustain.py" exact
~~~

The original optional smoke tests used bench.py olmoe and bench.py stock-test olmoe. The first plugin link exported only atlas_abi. Its preserved failure preceded a relink with explicit symbol exports. windows.cmake sets the Windows 10 target macros required by the vendor HTTP dependency. The final build recipe includes both corrections. No execution policy was changed.

## Offline review

Run verify.py to validate the original 78 process receipts without inference. Run metrics.py after analyze.py and compare.py to regenerate the efficiency, process and Pareto tables. The ratios in device_context.csv use whole-device deltas purely as context. The compiled paper source is paper.py and uses ReportLab 5.2.0 with the installed Georgia and Segoe UI fonts. The native-source folder in the package contains snapshots for inspection. Rebuild using the generators in the repository overlay.

Run analyze.py, compare.py and layout.py with the same interpreter on SERVER-OAH. These scripts process the raw files in place. audit.py additionally needs the enclosing archive. The scripts require no inference. The holdout is already frozen. freeze.py uses exclusive creation to prevent replacement. Compare holdout.sha256 before using it.

- raw contains one JSON per process. The original receipts include device snapshots, memory samples, status, stderr, routes, generated IDs, decoded text and SHA-256 hashes of token/logit streams. Temporary logit files are reclaimed at shutdown. Counters inside a session are cumulative.
- observations.csv assigns process-level I/O only to the first row of a stream. Its remaining per-request time includes the time between adjacent response completions. Last response includes teardown. See raw events for internal phase timers. NA indicates unavailable information. In mapped runs explicit aligned reads are zero by construction. See traffic.csv for demand and mapped misses.
- summary.csv aggregates a process or arm. statistics.csv describes question variation. paired.csv covers the five paired panel repetitions. equivalence.csv tests token, hash and grade parity. categories.csv reports the holdout. endurance.csv uses nonoverlapping wall-clock bins with sampled device deltas. Short boundary gaps explain small differences from the process total.
- io.jsonl contains starts, rejected configurations and the conservative budget charges. Credentials, private prompt data and model files are excluded. Model-specific learning snapshots are transient lab inputs and contain aggregate counters only. A fresh lab starts without history.

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
