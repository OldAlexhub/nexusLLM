# Install a local development copy

Use a separate directory and a database reserved for this checkout. The following procedure is for Windows x64 development. Keep a managed server on its existing installation until the [release gates](NEXUS_3_RELEASE_READINESS.md) have been cleared.

1. Install Node.js 22.13 or newer, Git, PostgreSQL client and server binaries, and Edge for browser verification. The tested PostgreSQL major is 18. Point `NXLLM_TEST_PG_BIN` to the bin directory if needed.
2. Check out the tested revision and run the following commands from its root in PowerShell.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
node scripts/test-postgres.mjs tests/integration/lifecycle.test.ts
npm.cmd run dev
```

3. Open [local Studio](http://127.0.0.1:8787). Use the single-use setup code from the local logs and create the owner. The dev runner provisions private PostgreSQL and writes ignored development settings. Keep these secrets local.
4. In Model Manager install a compatible runtime and import a licensed chat GGUF. Choose the default, ask an ordinary question, restart the development application and reopen the saved conversation. Review detected resources in Control Center → Setup.
5. Optionally enable an embedding model and add a small controlled knowledge document. Evaluate a known question before relying on the result. Open Intelligence Laboratory for a baseline. Save the model digest, configuration, panel and raw results.
6. Review [privacy](PRIVACY_AND_GOVERNANCE.md) and create an [isolated recovery drill](BACKUP_AND_RESTORE.md) before enabling automated work.

## Python workers

The auxiliary host uses an offline [bootstrap](../workers/requirements.txt) with no shared packages. Search, speech and training each have a separate provisioner. Shared installation would mix incompatible NumPy and Torch builds. The [version constraints](../workers/worker-constraints.txt) cover direct dependencies common to each worker's supported variants. Use the versioned manifests under `workers/studio` and `workers/training` for exact wheels, archives and digests. Install optional runtimes through Studio. Allow the initial downloads or provision verified assets before offline use. Check the CPU and CUDA inventories separately.

## Hardware choices

| Target | Initial choice | Evidence |
| --- | --- | --- |
| Dell OptiPlex 3000 SFF, i5-12500, 32 GB, 1 TB, Windows 11 Pro | CPU runtime, one chat slot, small context, reserve memory, schedule optional learning outside work hours | Owner-specified target. Repeat installation, evaluation and endurance on SERVER-OAH. |
| Alienware development workstation, Core Ultra 9 285, RTX 5080, 32 GB class | CPU for reproducible GGUF evaluation, CUDA for authorized experiments when the weight and runtime checks pass | Local training and competition executed. Available RAM varied materially. |

Check [training compatibility](TRAINING_COMPATIBILITY.md) for verified original weights, Python, PyTorch, VRAM and headroom. A GGUF alone enables inference only. The small CPU Qwen2.5 model is useful for verification. Select an everyday model from representative quality and latency measurements. Model and runtime licenses are independent of the application.

Desktop and VS Code installation follow the [companion guide](COMPANION.md). The Control Center is a Studio feature. No Phase 10 client installer is published.
