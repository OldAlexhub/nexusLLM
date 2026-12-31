# Production monitoring

Each eligible routed request records a route ID, generation, stage, category, timestamp, kind and elapsed milliseconds. A uniqueness constraint makes repeated signals for a request idempotent. Cancelled requests are excluded. No user questions, prompts, conversation text or answer bodies are copied to the health table.

**Rollouts** shows observed completions, errors, P95 completed latency and verified pass and wrong counts. Rolling windows span 24 hours, seven days, thirty days and a configurable 31–730 days, default ninety. Measurements are partitioned by generation, category and stage. The daily and rolling thirty-day summaries include recent comparison decisions, health, feedback and recovery events. Task Center receives the owner-only evolution section in its briefing.

A completed request proves that the request finished. To record quality, an owner selects an actual completed route in the current stage, supplies an independent verification source and records pass or wrong. A second verified outcome for the same route is disallowed. Apply a consistent sampling method. Selective review creates bias. Verification sources should contain a short non-sensitive reference only.

## Investigating a change

Check scope and task distribution before comparing periods. Compare frozen model, runtime, routing and resource identities. Inspect tool failures, input mix, source updates, user reports and host contention separately. A slow request or external service error alone cannot identify model regression. Production token use, energy, workload-matched causal attribution, every external action and a month of live observations have not been validated here.

The development measurements endpoint reports observed first-token times, P95, load samples, throughput, CPU, VRAM, RAM, tool time and grading outcomes by arm. Missing measurements stay null. Host peaks include other applications. Availability and numeric correctness of recovery are separate observations.
