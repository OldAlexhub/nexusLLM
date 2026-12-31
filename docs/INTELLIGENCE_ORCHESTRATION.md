# Adaptive routing · Phase 2

NEXUS uses a local, per-request policy. No provider subscription, training job, remote inference worker or new model catalog is required. Built-in AI Workspace chat defaults to Auto. Existing specialist drafts and published versions remain fixed until an editor explicitly selects adaptive models.

```mermaid
flowchart TD
    A[Workspace, project or editor] --> B{Eligible request}
    B -->|Existing contract or explicit evaluation| C[Original route]
    B -->|Personal or opted in| D[Owner policy and bounded intent analysis]
    D --> E[Skill scope and semantic policy]
    E --> F[Existing authorized skills]
    F -->|Complete or review| H[Reply and scoped outcome]
    F -->|Evidence for generation| G[Candidate admission and ranking]
    E -->|Text generation| G
    G --> I[Existing chat preparation and worker pool]
    I --> J[Validate format and evidence]
    J -->|Recoverable before output| G
    J --> H
```

## Use it

1. Build locally with `npm.cmd run build`. Use a development PostgreSQL instance and the existing migration runner. Migration `pg_021_orchestration.sql` adds two tables and two indexes. Original projects and evaluation runs require no backfill.
2. In **AI Workspace**, choose **By request** and the desired **Routing mode**. **Model & tools → Routing preferences & evidence** holds personal defaults, history, allowed automatic tools, optional classifiers, per-model RAM cap, retry limit and weight controls. Model selection stays separate from generation profile and reasoning effort. Selecting an explicit model pins generation. A selected evaluation keeps the legacy measured route.
3. In the project's **Model & Training** section, expand **Adaptive models** and check eligible models. Save the draft. Publication is a separate owner action for API, Desktop and VS Code. Clearing and republishing the list restores fixed routing. A configured adapter pins its approved base. Manual uses the configured model or the server default for personal chat. Explicit skill invocation and existing reviewed memory commands retain their own permission checks.
4. In a client built from this source use the routing selector beside the work mode. Project uses the server setting. Auto favors quick conversation while preserving capacity for strict requests, reasoning and multilingual work. Fast weights execution cost, Balanced trades cost against capacity, Deep emphasizes task evidence or available capacity. Manual suppresses automatic skills in ordinary chat. Review procedures, local filesystem modes and client confirmations remain separate. Local-only commands do not call the orchestrator.
5. Expand the reply summary for the category, complexity, model, completed skills, source count, context usage, validation, time and recovery. Review personal history or preview a policy revision and choose **Replay offline**. Saving a policy creates an immutable new revision. Disable adaptive routing for the legacy path. Disable decision history to skip future routing records. Existing chat and security audit retention still applies.

## Implementation boundaries

`context.ts` supplies existing services to `Orchestrator`. `Route` lives for one request. Its transient input includes the authenticated scope, latest question, prior turns, attachments, model pin and execution mode. Memory and source text arrive through scoped retrieval, after policy checks. They are never returned in the routing log. Client-supplied IDs cannot grant a new connector or adapter.

The classifier uses bilingual patterns, arithmetic parsing and prior user objectives for references. Ambiguous personal questions of at least 24 characters can use a warm local embedder. The seven-anchor semantic pass requires cosine similarity above 0.55 and a lead above 0.06. Optional structured classification uses the smallest idle eligible chat worker, a 24-token budget, a shared eight-second deadline and a closed label vocabulary. Its hint cannot dispatch a skill. The lease is released before final model admission. Only direct user text can initiate a new tool action. Conversation context can inform an answer without renewing past authorization.

**Labels** cover conversation, logic, mathematics, science, coding, debugging, code review, databases, analysis, statistics, forecasting, optimization, spreadsheets, documents, contracts, knowledge, research, current information, verification, memory, corrections, writing, professional communication, translation, Arabic, Egyptian Arabic, image, audio, file, browser, desktop, automation, planning, business and education. Labels overlap. Complexity runs from immediate through standard, analytical, advanced and extended. Dependency count, capability mix, tool count, risk, ambiguity, verification, length and explicit long-running work affect the result. Extended indicates complexity. It creates no autonomous background job.

## Contracts

| Path under `/api/studio` | Operation |
| --- | --- |
| `GET /routing` | Active version, revision and policy |
| `POST /routing` | Validate and save the complete replacement policy |
| `GET /routing/inspect` | Profiles, tools, category totals, last 100 decisions and 20 revisions |
| `POST /routing/{id}/feedback` | Save `approval` or `correction` on the current owner's decision |
| `POST /routing/{id}/replay` | Re-rank recorded eligible candidates and report newly blocked tools under a proposed policy |

Studio uses the current session, chat permission and existing mutation header. The message body accepts `routingMode`. Published specialist chat accepts optional `nexus_routing` with lowercase values `auto`, `fast`, `balanced`, `deep` or `manual`. Both streamed final chunks and regular JSON can include `nexus.execution`. The project information endpoint reports `capabilities.adaptiveRouting`. Base-model calls, application contracts and fixed projects retain their existing handling. Editor selection and structured build requests cannot invoke server shortcuts. API customer memory remains scoped by the existing reference.

Decisions contain version, revision, labels, numeric features, resource estimates, stage identifiers, outcomes and aggregate timing. They omit prompt text, answers, hidden reasoning, attachment names, keys and tool payloads. Inspect access is filtered by tenant and user. Published calls use the configuring owner's policy and log scope. Conversation deletion cascades. Responses to project clients expose only the summary. Approval and correction are descriptive. They never modify global policy or weights. Replay uses the recorded candidate set and current scoring code without loading models, repeating skills, recovering excluded candidates or predicting answer quality.

See [model profiles](MODEL_CAPABILITY_PROFILES.md), [tool routing](TOOL_ROUTING.md), [context](CONTEXT_MANAGEMENT.md) and [measurements](ROUTING_EVALUATION.md).
