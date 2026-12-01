# Application integration responses

The authenticated published-specialist Chat Completions API accepts `nexus_application: {name, instructions}` together with `response_format: {type: "json_schema", json_schema: {name, schema}}`. `GET /agents/{slug}/v1/info` advertises `capabilities.applicationResponses: true`.

This separates application instructions from the owner's natural message. The caller's contract stays in the fixed model context under the published specialist policy, and the latest user message is used for retrieval and authorization. The client response schema takes precedence over generic JSON presentation settings. Caller contracts cannot grant permissions or replace the published boundaries.

In this mode Nexus generates proposed application work. The caller validates and commits its own records and reminders. Nexus does not intercept the request with Studio automation/memory/research shortcuts, automatically write customer memory, or execute native tools/skills. `nexus_skill` and `tools` cannot be combined with application mode. General/hybrid specialists still enforce phrase and enabled semantic restrictions; strict source-only specialists remain unsuitable for application actions.

Responses acknowledge the mode with `nexus.application` (also present on streaming chunks). Clients must check this acknowledgement so an old deployment cannot silently ignore the contract. The durable `/tasks` API is unchanged and does not support this field.

Nexus Life uses this interface for its existing permission-filtered, transactional record/reminder operations. No provider substitution, model change, or reduction in published scope is required. Deploy this Nexus LLM update before Nexus Life 1.6.1, retaining the existing linked database, application secret, model paths and storage.

Validation: 26 gateway/skill/source tests pass, including real route-to-test-engine transport, application/Studio separation, boundary rejection, schema precedence, disabled incidental memory writes, and retained contract after history trimming. These are local tests; the owner's deployed 4B specialist still requires the live workflow check after deployment.
