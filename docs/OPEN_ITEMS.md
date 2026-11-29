# Open items and blockers

Updated 2026-11-29. All other implementation continues while an item is blocked. Do not remove safety limits, close unrelated applications, alter Windows paging, or change Nexus services to obtain a successful benchmark.

| Item | Kind | Evidence / required next step |
|---|---|---|
| Native NVMe inference | Current hardware availability | Workstation has 31.71 GiB physical RAM, but the latest preflight observed 8.3 GiB available against 5.9 GiB estimated work plus the unchanged 4 GiB reserve. [Refusal](../benchmarks/results/2026-11-29T21-13-21-789Z-e4-stream-smoke.json). Run the same pinned harness when sufficient RAM is actually available. |
| Larger-than-RAM engine | Unfinished engineering and validation | Current startup maps/prefetches model weights; expert commitment alone does not bound total memory. Implement and account for weights/KV/compute/startup before a safe physically constrained test. Qwen3-30B-A3B's 18.56 GB file is smaller than this machine's physical RAM. |
| Native performance advantage | Unmet experimental result | Earlier synchronous OLMoE smoke is substantially slower than upstream. NVMe calibration and simulations cannot substitute for an inference win. |
| Production access | Owner-managed access | The model share and installed source map are readable, but protected Nexus configuration/service inspection is unavailable. The last public health probe was unreachable. Owner performs [production acceptance](PRODUCTION_ACCEPTANCE.md); application work does not modify Nexus infrastructure. |
| DATABASE_URL | Unverified host lifecycle | Nexus UI lists it as supplied, while the reported migration process lacked it. Only a new actual deployment can establish that the migration environment receives the linked application's credentials. Keep URL/APP_SECRET out of Git and logs. |
| Larger training | Measurement in progress | Apache-2.0 Qwen3 4B Instruct 2507 original weights and community GGUF are downloaded and checksum-verified. Actual CPU coding inference passed six small trials. Real CUDA updates, CPU adapter inference and held-out training quality checks remain pending. The four existing SERVER-OAH GGUFs remain intact. |
| Training retention | Failed quality acceptance | Six real 0.5B GPU trials show seed-dependent general regressions; none passes all controls. Preserve all runs and use validation data for future configuration selection, with new independent final tests after any tuning. |
| General coding/reasoning/memory quality | Unfinished capability evaluation | Narrow browser successes coexist with negative coding/contradiction studies. Stronger models and representative independent tasks are required; do not label these hardware-only blockers. |
| Arbitrary test environments and broader tools | Unsupported execution scopes | Current sandbox supports synchronous JS/TS source only; external tools are reviewed reads. Full Node/Python/project runners, additional Git hosts, write tools and general autonomous collaboration require further scoped implementation and acceptance. |

Qwen2.5 3B remains excluded because its research license does not match ordinary commercial deployment. The owner delegated routine license selection; use suitable permissive alternatives without requesting another choice.
