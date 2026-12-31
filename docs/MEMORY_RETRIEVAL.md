# Retrieval and context budgets

A request carries a server-built `MemoryAccess`. Disabling memory, choosing a temporary conversation or blocking the tool closes the applicable route. Personal recall excludes restricted project records. Project recall requires ownership and exact project identity or a specific owner grant. Customer and agent keys remain separate. Recheck scope, expiry, conflict and revision before context assembly, including after waiting for a worker.

## Ranking

- Extract meaningful words, topic aliases, temporal intent and expected categories. PostgreSQL uses its existing generated `tsvector` and GIN index. Exact slots, explicit topics and scoped category expansion complement keyword matches. Up to 80 candidates are considered. Dates select an interval before scoring.
- If an embedding model is available, compare the local query vector against at most 1,024 recent vectors with the same model ID. At most 20 additional candidates enter scoring. Balanced requires 0.72 for semantic-only matches, strict requires 0.82. Sensitive and identity records cannot enter by cosine alone. Missing models or embedding errors leave the structured and text paths available.
- Exact names and typed relations reduce partial-name matches. Connection questions may follow one additional edge through at most eight labels and sixteen adjacent records. No fuzzy entity merge is attempted.
- Topic match, overlap, similarity, active project, pin, owner confirmation, importance, confidence and a modest recency weight influence selection. Repetition raises importance without proving correctness. One-off instructions suppress stored preferences. Inactive goals and conflicting facts are withheld from ordinary use. The highest-scoring results are deduplicated, capped by the caller and rechecked.
- Phase 2 already selects a model and profile. The assembled prompt reserves output, recent turns, document and attachment space and respects the worker context limit. Memories use up to 12–16% of the prompt budget and up to 45% of estimated spare capacity. Whole records drop from the tail instead of cutting numbers or units. User instructions take precedence. Only sanitized reference data reaches the model. Phase 3 receives selected evidence. Chat stores the IDs of selected memories so older replies can resolve current records on demand.

## Failure modes

The bounded vector window can miss older paraphrases. Exact topic queries still use the full authorized text index. A model switch needs incremental vector refresh. Namesakes with identical spelling need additional user-supplied context. Matching a fact does not ensure generation uses it correctly. An already delivered response and its chat transcript cannot be retroactively withdrawn by deleting a source. See [measurements](MEMORY_BENCHMARKS.md).
