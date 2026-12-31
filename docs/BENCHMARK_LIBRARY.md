# Benchmark library

The [source generator](../apps/server/src/modules/evaluation/library.ts) defines 200 task families and five deterministic scenarios per family. All 1,000 core prompt-and-context pairs are distinct. These are original controlled exercises distributed under the repository Apache-2.0 license. Fictional names, schedules, policies, reports, documents and session logs are fixture data. They make no claims about real people or companies. No third-party benchmark text or model output was used as a reference corpus.

| Category | Examples of distinct operations | Beginner | Intermediate | Advanced | Expert |
| --- | --- | ---: | ---: | ---: | ---: |
| Logical reasoning | Exclusion, counterexamples, partial orders, counting, graph paths | 25 | 35 | 25 | 15 |
| Mathematical reasoning | Unit conversion, probability, calculus, recurrence, optimization | 25 | 35 | 25 | 15 |
| Programming | Code tracing, function synthesis, SQL grouping, joins and windows | 25 | 35 | 25 | 15 |
| Document comprehension | Amendments, draft exclusion, dates, policy application and invoices | 25 | 35 | 25 | 15 |
| Memory and contextual recall | Entity binding, delegation, revisions, undo and timelines | 25 | 35 | 25 | 15 |
| Tool selection and execution | Arithmetic, aggregation, rates, packing and route calculations | 25 | 35 | 25 | 15 |
| Research and factual grounding | Source ID, provenance, revisions, estimates and corroboration | 25 | 35 | 25 | 15 |
| Arabic and English | Dialect, register, syntax, morphology, ambiguity and translation | 25 | 35 | 25 | 15 |
| Accuracy and uncertainty | Missing information, contradictory evidence and solvable controls | 25 | 35 | 25 | 15 |
| Multi-step problem solving | Reconciliation, dependencies, pricing, scheduling and capacity | 25 | 35 | 25 | 15 |

The labels describe intended difficulty. No empirical item-difficulty calibration has been performed. Five scenarios in a family share structure. Research is closed-document grounding. Memory tasks supply timelines, separate from the optional application retrieval path. The program execution subset is JavaScript and SQLite.

**Domain examples** are 18 separately selectable starter cases for data science, Python, R, SQL, JavaScript, TypeScript, React, Node.js, MongoDB, Excel analysis, public transportation, operational performance, contract interpretation, statistical reasoning, business decision-making, Modern Standard Arabic, Egyptian Arabic and professional English. A single example demonstrates pack mechanics. It cannot establish domain proficiency.

## Profiles and partitions

Quick Check rotates two non-protected families per category and samples a scenario by seed. Standard does the same for ten families per category. Comprehensive includes all 1,000 core items. Custom combines pack, category, capability, difficulty, partition and explicit IDs. Archived cases are excluded. A run supports 20 trials and eight targets, subject to a 20,000-observation limit.

Each category assigns entire families to development (60), validation (20) and protected (20). The memo, recall and report corpora have separate evidence across partitions. Shared operation descriptions are generic. IDs have the form `nx-category-family-scenario`. The SHA-256 fingerprint covers ordered, validated case definitions. The immutable run snapshot remains authoritative after edits. A published built-in change requires a version increment. Pack edits append a new revision and increment changed case versions. Archival creates a revision too.

Protected data is absent from normal chat, knowledge indexing, routing and training interfaces. The library is open source. A user with repository access or benchmark administration rights can read the answers. For a genuinely private examination, create a protected custom pack and control administrator access and exports. Repeated feedback on the protected split weakens its value as a holdout.

Training Center checks both sides of every training and validation pair against protected built-ins and every tenant pack revision, including archives. The checks run on upload, scheduling and execution. They normalize Unicode, case and punctuation, compare exact texts, detect long embedded passages, and flag token-trigram Jaccard similarity of at least 0.62 with at least four shared trigrams. Common short keys such as numbers and yes/no are not unique enough to block in isolation. Prompts remain protected. Generic tool descriptions are excluded. Paraphrases, translations and prior training elsewhere may evade these checks. An overlapping dataset is rejected without printing the protected reference.

## File contract

Studio accepts a JSON array or one object per nonblank JSONL line. Import limit is 2,500 unique cases and ten million text characters. The [strict schema](../apps/server/src/modules/evaluation/definition.ts) validates fields and method-specific reference shapes. This example imports as one case.

```json
[
  {
    "id": "dispatch-001",
    "version": 1,
    "category": "Operations",
    "subcategory": "Spare capacity",
    "difficulty": "beginner",
    "capabilities": ["arithmetic", "scheduling"],
    "prompt": "How many spare seats remain? Return one number.",
    "context": "Three shuttles each seat 12. There are 28 passengers.",
    "expected": "8",
    "method": "number",
    "tolerance": 0,
    "scoring": "One point for the correct number",
    "timeoutMs": 60000,
    "provenance": "Original dispatch exercise",
    "partition": "development",
    "dependencies": [],
    "archived": false
  }
]
```

The answer key is a string, including serialized JSON for structured methods. The answer is never appended to a candidate prompt. Provide enough context for the task, including any necessary schema or authorized source text.

| Method | Reference and additional input |
| --- | --- |
| exact, normalized, number, math, uncertainty | Literal value, numeric string or supported arithmetic. For uncertainty use UNKNOWN when evidence is insufficient. Optional `confidence: true` requests a JSON answer and confidence. |
| json, steps | JSON value or named expected fields |
| content | JSON array of required phrases and optional prohibited array |
| citation, grounding | Serialized object with answer and source. Include a line beginning with [source] followed by a space and containing the exact answer. |
| program | JavaScript reference function solve, tests containing input argument arrays and scalar output, dependency QuickJS |
| sql | Serialized ordered arrays, fixture rows for t(id, team, value), dependency node:sqlite |
| tool | Serialized tool, args and result from the [operation registry](../apps/server/src/modules/evaluation/definition.ts), dependency bounded tools |
| human | Rubric text. Optional anchors contain distinct answer strings and score strings 0, 0.5 or 1. See [judge controls](EVALUATION_METHODOLOGY.md). |

Run `node --import tsx benchmarks/reasoning/validate-lab.mjs` from the repository root. Validation checks distribution, uniqueness, partition boundaries, reference consistency, executable JavaScript traces, reference programs and independent SQL queries. Exact language keys and author-defined rules still need editorial review. An alternate valid answer can be rejected. Review evidence before drawing conclusions.
