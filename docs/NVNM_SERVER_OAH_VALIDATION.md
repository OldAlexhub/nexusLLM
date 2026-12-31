# SERVER-OAH validation procedure

No shell or test session on SERVER-OAH was available. The application URL and a workstation checkout do not provide a server benchmark. The only measured host in this archive is MOHAMEDGAD. Do not import those results as a server run.

## Prerequisites

Use a dedicated local research checkout of dev/nvnm-phase-15 with the [pinned build dependencies and two exact model fingerprints](NVNM_REPRODUCIBILITY.md). Prepare the standard x64 Release DLLs/import libraries in the checkout. Use the pinned llama.cpp source, Windows C++ tools, Git, installed Node dependencies and 64-bit Python 3.11+ with psutil and NumPy. gguf-py comes from that source. The optional probe uses PostgreSQL 18 binaries or NXLLM_TEST_PG_BIN. Keep at least 32 GiB free after staging and building. Use an internal NVMe NTFS volume, outside any production model, data, deployment or service directory. Avoid links or redirected paths. The runner never fetches weights. The pinned source preparation can fetch the source if absent.

Run in PowerShell from the research checkout, adjusting the local folders. This command includes a separate disposable localhost database workload.

~~~powershell
.\research\nvnm\run-phase15.ps1 -Server -Root 'C:\NexusLab\nvnm' -Models 'D:\Models' -Trials 5 -Seconds 3600 -Resume -Probe
~~~

Use -DryRun to preview the plan. The -Server guard requires the actual host name and checks Dell, OptiPlex 3000 and i5-12500. Review inventory.json for Windows 11 Pro, installed module capacities, actual CPU feature probe, NVMe identity, geometry and free space before interpreting. Stop if drive mapping is ambiguous. AVX2 and AVX-VNNI are required for this reviewed backend. A different ISA requires a separately compiled and checked baseline/kernel pair. If a different bus is present, record it and prepare a distinct approved protocol. Do not label it NVMe.

The driver serializes campaigns under one NVNM_ROOT. Keep this root private and fixed. STOP requests termination and persists. PAUSE defers the next inference trial. The monitor preserves a minimum 6,144 MiB reserve and the original commit, device space and watchdog rules. Increase -ReserveMiB or -FreeGiB if needed. The default dedicated storage quota is 8,192 MiB. -Seconds is a scheduling window after preparation. Current operations, safe cleanup and the optional probe can extend past it. If a stage is refused, preserve the failed file, allow existing load to subside and repeat the command with the same binaries and settings. Do not circumvent admission. After changing the build, use a fresh -Output phase15-label. A persistent partial pack requires inspection or a fresh label. Avoid rebuilding in a running campaign.

Read C:\NexusLab\nvnm\phase15\SERVER-OAH\report. Run the offline validator against that report. Inspect counts, checks and errors even on successful command exit. Require five exact C/E/M/L pairs per workload, reference-matched IDs, routing and all logits, restored bindings, intact pack, controlled delivery and an adequate health sample. Report cold and warm cases separately when observed. The window after a fresh worker launch alone does not qualify as cold. Repeat longer requests using the documented optional commands only within available headroom. If A/B cannot be admitted, an upstream sparse comparison is unresolved. A larger-capacity model is a separate gate described in [capacity](NVNM_PHYSICAL_CAPACITY.md). Never pool different hosts or deploy these DLLs to production.
