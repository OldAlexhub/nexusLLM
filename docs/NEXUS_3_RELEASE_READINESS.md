# Release decision · development branch only

**Hold the official release.** The branch is suitable for isolated engineering evaluation. The current champion stays selected. The controlled rollback drills grant no operational authority. No production migration, installer publication, release tag or automatic promotion is part of this work.

## Component review

| Component | Classification | Basis or condition |
| --- | --- | --- |
| Schema 028 and rollback in a disposable database | Verified | Populated upgrade, versioned outbox, recovery and record checks |
| Local arithmetic, supported task approvals and controlled recovery | Verified | Named [acceptance cases](PHASE_10_ACCEPTANCE.md) only |
| Studio, model loading, voice, live web and tool dispatch | Verified with limitations | Browser and service results depend on available assets, connectivity and substantial RAM headroom |
| Memory, retrieval, coding, connectors and device bridge | Verified with limitations | Scoped test cases. Client presence and approval for applicable operations |
| Owner policies, events, campaign priorities, reporting and health | Verified with limitations | Durable state and bounded operations. No long-term traffic or wall-clock service guarantee |
| Encryption, backup, isolated recovery and emergency controls | Verified with limitations | Small installation drill. External dependencies, live switchover and full rack loss untested |
| Local adapter training and research comparison | Experimental | Genuine optimizer and comparison evidence. No generalization claim |
| CUDA experiments on the target CPU server | Requires additional hardware | Compatible local accelerator and runtime needed for CUDA. No network offload |
| Hands-off model replacement | Requires owner acceptance | Stronger independent evidence, maintenance process, shadow observations and signed owner authorization needed |
| Arbitrary conversational administration, cross-generation longitudinal comparisons and fully automated recovery of every failure | Incomplete | Supported commands, evidence and drills only |
| Original weights or runtime missing for a chosen model | Blocked | Supply matching licensed artifacts and confirm identity and admission first |
| Enterprise operations | Blocked | Needs multi-user assurance, operational ownership, recovery, security and capacity reviews |

## Deployment decisions

| Intended use | Current decision | Required acceptance |
| --- | --- | --- |
| Personal local use | Supervised pilot only | Install in isolation, review policy, verify backups and correction behavior |
| Development workstation | Suitable for testing | Use a separate database, verified assets and bounded concurrency. Reproduce local results with the current checkout |
| Continuous server | Hold | Repeat on SERVER-OAH with measured response-time limits, long-duration trials, storage forecasts, worker recovery and supervised rollback |
| Automated learning | Controlled synthetic pilot | Approve sources and scope, review incorrect examples, revoke access during a session and inspect outputs |
| Automated training | Lab only | Require explicit program, reviewed examples, checkpoint and compatible original weights. Rehearse interruption and rollback |
| Automatic model promotion | Keep disabled | Qualify on sealed independent primary and retention panels, pass cost and reliability gates, review a canary and authorize activation |
| Enterprise deployments | Hold | No enterprise SLA, compliance certification, fleet management or independent operational sign-off |

## Owner checklist

1. Retain the last known-good build, database, storage, keys and model checksums. Restore a trusted copy in a separate location and confirm access with external tools disconnected.
2. Use the [setup](NEXUS_3_INSTALLATION.md) and [upgrade](NEXUS_3_UPGRADE.md) procedures on the actual target. Check privacy, memory correction, tool permissions and offline operation. Verify real desktop and VS Code client versions against that server.
3. Establish representative matched panels and latency goals. Keep the base generation and raw comparison records. Test a real request during background work and time the stop and recovery.
4. Begin with manual operation. Enroll one schedule at a time. Verify one unwanted action is refused and one permitted assignment finishes without the browser. Review daily evidence against actual output files.
5. Run [endurance profiles](ENDURANCE_TESTING.md) through a full week. Inspect missed work, delays, duplicates, urgent alerts, capacity and recovery with the treatment of private data documented.
6. Reconcile all open [limitations](NEXUS_3_KNOWN_LIMITATIONS.md) and regression evidence. Record the tested commit, risk owner, accepted exclusions, recovery plan and independent release authorization. A GitHub development branch is only an engineering checkpoint.
