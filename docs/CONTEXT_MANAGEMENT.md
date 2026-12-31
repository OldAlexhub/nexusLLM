# Context management

```mermaid
flowchart LR
  H[Authorized thread] --> A[Task and relevance]
  P[Project and user constraints] --> F[Protected instructions]
  R[Authorized KB and memory] --> E[Ranked evidence]
  D[Segmented files and tool results] --> E
  A --> B[Per-slot allocation]
  E --> B
  F --> B
  B --> C[Scoped prompt or visible overflow]
```

The request carries the current user message and the same authorized history used by existing Studio or API chat. Recent user questions help distinguish a follow-up from a new objective. For “Do the same for November” or “طب قارنهم بالسنة اللي فاتت”, the classifier looks back up to three prior user turns for topic labels. The model receives the retained thread. This heuristic cannot reliably resolve every pronoun or reconstruct a missing attachment. A follow-up label is never a permission grant. A previous assistant reply can still be exported by the existing explicit export workflow.

## Allocation

1. Apply project rules, explicit application constraints and identity-scoped retrieval first. API application requests stay on their existing fixed route. Use the existing memory service for personal, project, agent and customer isolation.
2. The existing attachment service segments document text around 1,000 characters with a 1,500-character cap and overlap for prose. The knowledge service retains its lexical and available semantic retrieval. Rank retrieved excerpts by term overlap, original rank, file priority and summary indication. Deduplicate exact text per document version and prefer coverage across documents. Retain document IDs, titles, sections and versions for citations.
3. The worker lease supplies context per slot. Reserve the effective generation budget and 64 tokens, then apply the inference profile's context share. Trim ranked excerpts while the system and evidence share exceeds 70% of that input allowance. A required attachment with no surviving excerpt raises a context error.
4. Preserve the fixed instruction block and current user message. Rank earlier turns using query overlap, recency and speaker. Numeric constraints, date-like values, explicit corrections, directives and name patterns in user messages receive priority. Extract relevant sentences from oversized lower-priority turns without paraphrasing values. Keep original role and chronological order. Report overflow rather than silently dropping recognized essential constraints. A configured alternative can be tried before output.
5. File, retrieved and computed text uses the existing sanitized reference blocks. Prior project-policy refusals are excluded as example answers. Embedding and optional classification receive a short current query. A calculator receives expressions. The final generative step receives the fitted history. Intermediate calculations are not prompts to an unrestricted agent.

Inspect a reply to see estimated budget, consumption, memory and citation counts and omitted turns and excerpts. Private decision details additionally record compressed turns and source kinds. The log excludes source text and hidden model reasoning. The ordinary conversation still retains its authorized messages and citations.

## Limits

The budget uses a token estimator and conservative per-message overhead. The extractive summary cannot guarantee human-level judgments about importance, especially for names, implicit constraints or references far back in a thread. Detailed source coverage is limited to selected excerpts. A numeric-presence check can reject unsupported figures during mixed table synthesis. It cannot detect every sign error, misattribution or semantic contradiction. If validation fails after the bounded retry budget, return the earlier computed table with an explicit limitation. For exact rate checks, use the structured input described in [tool routing](TOOL_ROUTING.md).
