# Nexus LLM research papers

**Sole author and principal investigator**  
Mohamed Gad, MSDS  
Old Alex Hub, LLC  
Orlando, Florida, USA

## Current ATLAS sources

- [Server report](../research/atlas/adaptive-residency/RESEARCH_REPORT.md) · [Citation](../research/atlas/adaptive-residency/CITATION.cff) · [BibTeX](../research/atlas/adaptive-residency/ATLAS.bib)
- [Workstation manuscript](../research/atlas/manuscript/ATLAS.tex) · [Citation](../research/atlas/CITATION.cff) · [BibTeX](../research/atlas/ATLAS.bib)

**Version note.** The ATLAS PDF, Word and ZIP downloads below predate this authorship revision. Use the linked sources for the current byline and disclosure.

## Project ATLAS on SERVER-OAH

[Read the draft paper](ATLAS-SERVER-OAH.pdf) · [Download the evidence archive](ATLAS-SERVER-OAH.zip)

The archive contains 78 run records and seven reports. After extracting the archive,
open `research/atlas/adaptive-residency/RESEARCH_REPORT.md` for the findings and
`RESULTS.md` for the comparisons. The underlying tables are `summary.csv`,
`paired.csv`, `equivalence.csv` and `endurance.csv`.

### How the experimental worker runs inference

The CPU-only experiment runs Qwen3-30B-A3B with a bounded pool of expert weights.
The model router still chooses every expert. The retention policy decides which
weights to keep between requests. This code runs in an isolated research checkout.

```mermaid
flowchart TD
    A["Prompt tokens or next generated token"] --> B["CPU inference worker"]
    B --> C["Router selects experts for the layer"]
    C --> D{"Expert already in the pool?"}
    D -->|Hit| E["Reuse the resident weights"]
    D -->|Miss| F["Reserve a slot and protect active experts"]
    C -.-> G["Update per-expert usage statistics"]
    G -.->|Rank eviction candidates| F
    H["RAM and commit limits"] -.->|Constrain pool size| F
    F --> I{"Weight access mode"}
    I -->|Explicit reads| J["Read aligned blocks from the SSD"]
    I -->|Mapped views| K{"Pages already in Windows memory?"}
    K -->|Yes| L["Use cached pages"]
    K -->|No| M["Fault missing pages from storage"]
    J --> N["Bind gate, up and down weights"]
    L --> N
    M --> N
    E --> O["Run the selected experts on the CPU"]
    N --> O
    O -->|Next layer| C
    O -->|Last layer| P["Compute logits and select a token"]
    P -->|Continue| A
    P -->|Stop| Q["Compare token sequences, logit hashes and grades"]
```

**How to read the results.** The pool and Windows file cache are separate.
A pool miss can use a page already in RAM. The pool limits below exclude
Windows file cache, model buffers and other process memory. Whole-drive counters
include other activity on the server.

| Comparison | Measured outcome | Interpretation |
| --- | --- | --- |
| Persistent explicit reads (D) and warm mapping (map8), 256 MiB pool | 240.41 to 2.10 GB of drive reads and 697.07 to 90.54 seconds on 12 prompts | All 12 token sequences matched. Available file cache matters. |
| Adaptive retention and frequency decay at batch size 8, 512 MiB pool | 1,193 additional hits on average per 12-prompt run over five pairs | All 60 outputs matched. Median elapsed time fell by 0.004 seconds. Drive reads varied in both directions. |

## Earlier papers

- [Nexus LLM research paper](NEXUS_LLM_Research_Paper.pdf) · [Editable document](NEXUS_LLM_Research_Paper.docx)
- [ATLAS workstation study](ATLAS.pdf) · [Editable document](ATLAS.docx) · [Briefing](ATLAS_Briefing.pdf) · [Research package](ATLAS_Research_Package.zip)

## AI Assistance Disclosure

The author conceived, developed, and directed this research. OpenAI Codex was used as a supplementary tool to accelerate experimental implementation and execution.
