# Automatic rollback and recovery

## Operator procedure

Open **Rollouts**. Verify category, scope, generation, stage and recovery target before confirming **Roll back now**, or set an explicit future time and schedule recovery. Repeat for every affected scope if a wider withdrawal is necessary. Check the recovery event, the new slot state and a known answer through the restored route. A scheduled action needs the automation process running.

A load, identity or isolation signal is critical. Consecutive failures or timeouts trigger the operational threshold. Verified wrong answers require a full independent quality window above the tolerated rate. A single downvote is insufficient. The default settings are three consecutive failures and over 20% incorrect in 20 verified outcomes. Only detected signals can trigger recovery. Hardware pressure and context mismatches require investigation.

## State transitions

1. Lock the affected slot and compare the expected generation, version and stage. Switch to recovering, stop admission, clear scheduled recovery and persist the reason.
2. Walk parent generations in the same slot. Skip incompatible or unauthorized configurations. Verify historical status, artifact identity and inference before restoring a parent.
3. If no compatible parent survives, verify that the configured default still matches the frozen foundation and probe it directly. Failure leaves an explicit unavailable slot. Normal routing remains independent of that slot.
4. Atomically restore the verified parent or release the overlay, quarantine the failed run, clear bindings, record a diagnostic event and queue eligible aggregate feedback. The default cooldown is 24 hours. A failed artifact is blocked from redeployment into the same slot.

The automation recovery poll revisits checking or recovering states older than two minutes. In-flight work is not forcibly killed. A stale operator or worker cannot replace a newer pointer. Health probes check loading and a nonempty completed inference. The probe also records numeric correctness separately. A health pass alone is insufficient evidence of quality.

Before database downgrade, disable schedules, stop writers, finish or cancel jobs, restore baselines and back up the evidence database. Only then use [rollback-phase9.sql](../scripts/rollback-phase9.sql). This destructive schema rollback refuses active slots and unfinished comparisons. It removes Phase 9 history. Prefer an operational rollback for an individual incident.
