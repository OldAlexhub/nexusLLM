# Controlled rollout

Stages default to 5%, 25% and 100% of eligible new conversations. The owner may set two to ten strictly increasing percentages ending at 100. Each expansion requires at least 20 recorded completions and 60 minutes by default. For small personal installations, progress may take days. A percentage does not guarantee an exact request count.

Before activating, review the category, scope, replacement, foundation and recovery path. Confirm the manual action. The server checks current owner permissions, policy freshness, shadow results, recomputed comparison, artifact identity, original default and both inference probes. Generation creation, prior status, pointer and audit are committed together using transaction-scoped advisory and row locks. See [PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html).

The provisional state is **checking**. Ordinary traffic cannot select it. A second identity and inference check commits **canary** or **stable** using a version condition. Failed checks invoke recovery. Later stages repeat the guarded transition. A scheduled rollback prevents expansion. The design follows the limited exposure and observation principles in [Google's canarying guide](https://sre.google/workbook/canarying-releases/).

A deterministic hash of slot plus tenant, user and conversation determines admission. A binding retains the original selection across expansion. Baseline cohorts keep their ordinary route. New requests without a conversation receive independent buckets. Rollback clears bindings for that slot. Explicit model and project constraints always take precedence.

The disposable fixture uses 25% then 100%, two completions and no artificial waiting period. It exercises concurrent callers, exits the activation process after the provisional commit, then recovers from a fresh process against the same disposable database. It does not establish arbitrary power-loss or long-running production reliability.
