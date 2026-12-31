# Champion-aware routing

The Phase 2 router applies the existing profile and resource filters before asking Evolution for a preference. A generation can only reorder a candidate already admitted to the request. The route retains its model checks, context limits and existing fallback rules.

- Manual mode, an explicit selection, a pinned model or adapter, a strict boundary and API requests bypass champion preference.
- Project requests resolve an owned project via the agent ID. Personal adapters apply only to their owner in personal chat. Broader slots cannot introduce a private adapter.
- Category matching starts with specific task cues, then applicable efficiency and general options. Within a category, an eligible project or personal scope precedes organization and installation.
- The slot and generation must agree. Checking, recovering, unavailable, rejected and quarantined configurations are ineligible. An existing conversation can retain its approved historical generation as a rollout expands.
- Model SHA and license are checked before dispatch. Adapter loading verifies the expected hash, owner, training state, source restrictions and base. The internal prepared-input field is supplied by the server. Clients cannot select a privileged adapter by posting a generation ID.

The decision records a routing reason and selected adapter. A failed private adapter load reports the fault and retries the already admitted base without duplicating the user request. The default-model setting stays unchanged throughout. Admission to a slot never grants extra tool or memory permissions.

The disposable test drives Orchestrator, Chat and local completion for math and coding, checks manual selection and unrelated fallback, and verifies sticky control conversations across expansion. It uses a single training artifact in two slots. It does not exercise every project, language, tool or physical device.
