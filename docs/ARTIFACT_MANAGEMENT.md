# Assignment artifacts

Committed files live in PostgreSQL `assignment_artifacts` as immutable bytes. Each has a unique ID, parent task, producing node, revision, timestamp, name, MIME type, size, SHA-256 and source metadata. Owner, project and series follow the task foreign key. Each scheduled slot gets a separate assignment. A revised assignment retains earlier files.

Open the task to preview the evidence report and download individual files. **Export execution report** produces private JSON containing the plan, decisions, node summaries and recent history. Keep these exports private. Studio sends active formats as downloads with a restrictive content security policy.

- Office and PDF output uses the existing local renderer. The reader checks PDF and DOCX text, XLSX sheet identity and cells, CSV rows and PowerPoint slide titles. These are structural checks. Fonts, pagination and long-slide layout still deserve visual review.
- JSON values are compared with the input. HTML escapes the text. SVG bars are derived from the selected numeric series and checked against values. ZIP contents round-trip to their source bytes.
- Coding results include test evidence, a reviewed-source archive and a whole-file patch when a change passed the selected tests. Original files remain unchanged.
- Analysis emits a Node reproduction script and a digest manifest. Pass a JSON array of rows including the header on standard input. Example from the repository root

```powershell
Get-Content -Raw benchmarks/results/tasks/input.json | node benchmarks/results/tasks/reproduce.cjs
```

Per-task and owner byte quotas prevent an over-budget commit. Existing artifacts survive cancellation, expiration and failure. The owner retention setting controls cleanup of archived files, defaulting to 90 days. Textual history remains until the parent record is removed. Removing a linked project or conversation cascades to the associated task records. Save important work before removing those parents.
