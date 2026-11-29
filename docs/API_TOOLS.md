# External API tools

In **Agents → My external API tools**, save an HTTPS endpoint you are authorized to read, a purpose, optional query field names, and an optional bearer credential. Review the authorization checkbox and save. Use **Test** with a JSON object such as `{"q":"refund policy"}`; use `{}` when there are no query fields. Then enable **Call selected HTTPS APIs** in a task and select the tools it may use. Saved workflows retain the same selection.

Each integration belongs to its creator in one workspace. Other users cannot list or invoke it, including other platform owners. Agents receive the selected tool IDs, descriptions and allowed field names; the endpoint and credential stay outside the planning prompt. The provider receives the query values the agent supplies. Successful responses are recorded in the owner's private task history and can inform subsequent steps. Treat provider descriptions and responses as untrusted reference data.

Credentials are encrypted at rest using the application's existing secret box. They are never returned by management routes or written into audit details. Use the bearer field for secrets, not the endpoint URL or description. Literal credential echoes and decoded JSON string echoes are removed from returned text; this is not a guarantee against a provider deliberately transforming or encoding a secret. Only supply credentials to providers you trust.

## Bounds and lifecycle

- HTTPS GET only, with normal certificate verification. No redirects, cookies, proxy configuration or reused connections. JSON and plain UTF-8 text are supported.
- Private, loopback, reserved, link-local and unsupported IP ranges are refused. All returned DNS addresses must be public; one verified address is pinned for the connection, preventing a second DNS lookup from changing the destination.
- Endpoints and credentials are immutable. Revoke a tool to erase its stored credential and block new calls. Running calls check for revocation and owner permission changes every 500 ms and again before returning their result. A request already sent cannot be recalled from the provider.
- At most 20 active integrations per owner/workspace, eight selected per task, and eight variable query fields per integration. Query values are strings of at most 1,000 characters. Fixed endpoint query parameters cannot be overridden by generated fields.
- Requests have a ten-second deadline and a 64 KiB response limit; the returned excerpt is at most 6,000 characters. Excerpts can truncate JSON and are reference text, not a guaranteed complete JSON document.
- One request per user and two per application process can run at once, with twelve starts per minute per owner/workspace. These concurrency and rate counters are process-local. Task execution also retains its step, token and wall-clock limits.
- Completed tool steps are checkpointed. An interrupted GET may run again after recovery. Configure only side-effect-free read endpoints; GET alone cannot guarantee that a provider performs no writes.

Revoke and recreate an integration to change its configuration, then update any saved workflow that selected the old ID. Revocation does not delete earlier task observations. Keep `APP_SECRET` stable across deployments and include the encrypted integration records in database backups.

## Verification and remaining work

Automated coverage checks endpoint filtering, mixed DNS answers, pinned lookup, TLS settings, redirect refusal, byte bounds, credential encryption/redaction, ownership, CSRF, revocation during execution and task selection restrictions. The browser scenario uses a real local Qwen2.5 0.5B planner with a controlled API response. A separate real HTTPS GET to this project's public GitHub API returned HTTP 200; see [transport smoke evidence](../benchmarks/results/2026-11-29-api-transport-smoke.json).

This feature supports explicitly configured read APIs. [Approved MCP read tools](MCP.md) are also available with separate discovery and approval. [Scoped PostgreSQL lookups](DATABASE_TOOLS.md) are available to platform administrators. Arbitrary web browsing, write APIs, OAuth refresh flows and full multi-agent collaboration remain separate work. Production connectivity on SERVER-OAH has not been verified.
