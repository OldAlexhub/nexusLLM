# NEXUSLLM 4.0 • Project ATLAS

**When recency fails in SSD-backed mixture-of-experts inference**  
Mohamed Gad, MSDS · Old Alex Hub, LLC · Workstation study · 1 January 2027

A global 65-slot cache on OLMoE saw zero hits on 16,384 decode lookups. Layer order explains the result. Aging frequency counts recovered useful experts without changing the output. The same loader ran a Qwen3-30B-A3B file through an expert pool as small as 256 MiB. The file fits in installed RAM.

Start with the [manuscript](manuscript/ATLAS.pdf), [editable Word copy](manuscript/ATLAS.docx), [briefing](supplementary/Briefing.pdf) or [24-question acceptance report](ACCEPTANCE.md). The [abstract](supplementary/ABSTRACT.md), [executive summary](RESULTS.md) and [research checkpoint](STATUS.md) summarize the findings for different audiences.

## Evidence map

- [Protocol](METHODOLOGY.md) and [extension](experiments/EXTENSION.md) separate original decisions from later transfer.
- [Study ledger](EXPERIMENT_REGISTRY.md) records controls, tests and dispositions. [Appendix](supplementary/APPENDIX.md) describes implementation and measurement.
- [Evidence and limitations](LIMITATIONS.md) and [future work](FUTURE_WORK.md) identify what a reviewer can challenge.
- [Prior work](bibliography/PRIOR_WORK.md), [BibTeX](bibliography/sources.bib), [model acquisition](manifests/ACQUISITION.md) and [readiness checklist](supplementary/READINESS.md) cover provenance.
- [Reproduction](REPRODUCIBILITY.md) explains the PowerShell entry point and offline analysis. Run commands from the repository root. No downloads are built into ATLAS.
- [Workstation receipts](results/MOHAMEDGAD), [derived tables](tables/MOHAMEDGAD), [charts](figures) and [source](manuscript/ATLAS.tex) are local. There is no server cohort.

The archive contains a repository overlay. Extract it in a separate working directory for offline review. For a native rebuild use a clean checkout at the recorded revision and apply the overlay there. Changes affect development paths only. Neither the package nor its results authorize a production rollout.
