# Competition execution

Choose a foundation, challenger, objective, category, mode and assessment in Arena. Advanced inputs accept arrays such as `[{"modelId":"mdl_...","adapterId":"train_..."}]`. The current slot supplies the champion. The foundation remains an anchor, and additional references run on identical cases. The laboratory permits at most eight total arms and the engine limits one comparison to 12,000 non-shadow responses.

| Mode | Design |
|---|---|
| Direct | One challenger against the current configuration |
| Three-way | Separate champion, foundation and challenger |
| Multiple | Two to five challengers with multiplicity correction |
| Specialist | One specific capability with general retention |
| Efficiency | Lower latency subject to quality preservation |
| Retention | Focus on preservation using the same conservative approval gates |
| System | Development comparison with a restricted specialist and no production promotion |
| Historical | Supply one or two additional compatible reference configurations |
| Cross | Different foundation IDs under the same local limits |

Development uses the seeded Laboratory library with one item per category and subcategory family. Topic filtering is implemented for a subset of domains. Inspect the actual cases before interpreting exploratory results. Use a curated panel for specialty claims. Direct development inspection shuffles arm presentation per case. Independent grading sees the answer and rubric. Owners can infer identity from content or timing, so this is limited blinding.

## Protected panel contract

Upload a JSON array of `{role, family, item}` records in Arena. Use unique stable family labels across independent questions. Each item follows [the existing definition](../apps/server/src/modules/evaluation/definition.ts), including provenance, expected output, category, scoring rule and timeout. Set partition to `protected`. Supply primary, retention and shadow cases. Human-only or live tool checks are ineligible. A family cannot cross roles or categories. Repeated templates stay together. Sealed material is accessible to the evaluator and exclusion checks, with aggregate results in Studio. The uploader is trusted to have rights and independently prepared the questions. Avoid private conversations, credentials and source documents.

A sealed run consumes exact prompts, normalized templates and family IDs once per tenant, including after cancellation. Rotation requires fresh data. Content checks cannot detect every semantic paraphrase or unknown pretraining exposure.

## Execution

The job shuffles the arm and case order deterministically, reverses arm order on alternate trials and runs one arm at a time. It probes the model first, uses the existing worker pool for loading and eviction, and honors its RAM preview. A paused job retains finished observations. Resume skips committed position, arm and trial keys. Missing responses or null grades block selection. Token-limit completions graded incomplete count as failed cases. The job stores duration and seed, and reports progress before any decision. A single trial can still have cache and order effects.

Schedules support new training checks hourly, daily, weekly, calendar monthly and custom hourly intervals. Repeated checks skip unchanged configuration fingerprints. Training mode follows the latest compatible private trained run. A consumed sealed schedule disables itself. Review interruptions and refresh the panel when needed. Background checks yield to interactive work. A RAM limit applies to the worker estimate. Wall-time limits apply to an attempt with prior recorded inference time deducted on resume. Overhead and interrupted in-flight work are not a cumulative billing meter.
