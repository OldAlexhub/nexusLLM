# Hardware baseline · MOHAMEDGAD

These measurements apply to the Alienware Aurora ACT1250 workstation. SERVER-OAH was not available as an authorized local execution target. Re-run inventory there before using any sizing decision.

| Component | Observation |
|---|---|
| Processor | Intel Core Ultra 9 285, AMD64, 24 physical and 24 logical, 36 MiB reported L3 |
| CPU feature probe | AVX, AVX2, AVX VNNI present, AVX-512F absent |
| Memory | Two 16 GiB DDR5 DIMMs configured at 5600 MT/s. Windows reported 34,043,850,752 usable bytes |
| Operating system | Windows 11 Home x64, build 26300 |
| Page file | Automatic management, 24,576 MiB allocated at inventory. System commit limit about 55.7 GiB |
| Research volume | C, NTFS, physical drive 0, PC SN740 NVMe WD 1TB, firmware 73914109, 512-byte logical and physical sectors, healthy, ~237 GB free initially |
| Repository | D, USB disk. Models, read fixture, logit files and binaries for timed jobs staged on C |
| Build | MSVC x64 Release, C++17, pinned CPU-only b12774. No CUDA or Vulkan |
| Sensors | No reliable CPU temperature, SSD temperature, SMART media counters, link generation or controller queue limits returned. No estimated temperature substituted |

Inventory records the background CPU sample, process count, physical and commit counters, page file, standby totals, compiler and binary discovery. Per-trial start and end snapshots provide the time-varying context. There were hundreds of other processes. Their varying demand affected admission. No processes were closed to create space.

The eligible dense 491,400,032-byte Qwen2.5 and 4,213,512,672-byte sparse OLMoE GGUFs were fingerprinted. Additional files include Qwen3 4B and an 18,556,685,824-byte Qwen3 30B MoE. The latter is smaller than installed memory, exceeds this scratch budget and is outside this adapter's validated layouts. No downloads. The [machine-readable inventory](../benchmarks/results/nvnm/study.json) uses the last campaign snapshot. Per-run state is stored in the compressed observations.
