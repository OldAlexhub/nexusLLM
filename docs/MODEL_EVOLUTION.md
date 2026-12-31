# Model evolution

Use **Workspace tools → Intelligence Evolution Center** as the active platform owner. Start in Arena with a development comparison. Review paired results and lost capabilities before spending a fresh sealed panel. A new installation uses personal scope and manual review. No installer, model file, production default or API project is updated by the migration.

## Architecture before this change

At `7776061` the Laboratory could freeze configurations, run local inference and grade responses. Phase 2 admitted models to routing under context, compatibility and hardware limits. Chat could load a private adapter for isolated evaluation. Learning and Academy supplied independent practice, and continuous training recorded snapshots and checkpoints. The Phase 8 approval block deliberately prevented experimental adapters from becoming conventional approved adapters. Those facilities lacked a transactional link between a measured improvement and a reversible deployment.

## Components

| Layer | Responsibility |
|---|---|
| [Registry](../apps/server/src/modules/evolution/registry.ts) | Verify ownership, snapshot model, adapter ancestry, runtime, policy and panel |
| [Competition](MODEL_COMPETITION.md) | Persist a precommitted plan, execute sequentially, checkpoint each response |
| [Statistics](STATISTICAL_EVALUATION.md) | Compare paired families, adjust uncertainty, separate quality and efficiency |
| [Governance](EVOLUTION_GOVERNANCE.md) | Enforce consent, immutable evidence, conflict checks and review |
| [Shadow](SHADOW_EVALUATION.md) and [rollout](CONTROLLED_ROLLOUT.md) | Replay independent requests, verify a provisional generation, expand eligible cohorts |
| [Routing](CHAMPION_ROUTING.md) | Apply eligible champions after Phase 2 admission |
| [Monitoring](PRODUCTION_MONITORING.md) and [rollback](AUTOMATIC_ROLLBACK.md) | Process request health, recover a previous version, quarantine failed evidence |
| [History](MODEL_GENERATIONS.md) | Trace artifacts and outcomes to their decisions |

The server constructs one Evolution service in `context.ts`. The existing Jobs service owns comparison, replay and governance jobs. Automation polls schedules, recovery and authorized work. Studio uses the authenticated `POST /api/studio/evolution` route. The clients continue to use the existing server routing interfaces. Model work remains on one host.

Read the [acceptance register](PHASE_9_ACCEPTANCE.md) before enabling any deployment policy. The measured adapter failed. No live rollout was attempted.
