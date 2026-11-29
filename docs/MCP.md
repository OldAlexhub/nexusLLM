# Approved MCP read tools

Open **Agents → My MCP tools**, enter a trusted public HTTPS endpoint and an optional bearer credential, and choose **Discover MCP tools**. Discovery performs initialization and lists definitions without calling tools. Review the definitions, select up to eight read tools, confirm your authorization, and choose **Approve selected read tools**. In the task builder, enable **Use selected MCP read tools** and select the tools for that task. Saved workflows retain those tool IDs. The provider receives generated arguments; observations are saved in the task owner's private history.

The client uses the official TypeScript MCP SDK 1.32.2 and [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), including JSON and SSE responses, negotiated protocol/session headers, paginated discovery and session termination. It follows the [initialization lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle). It does not open the optional unsolicited event stream, replay disconnected calls, launch local executables, provide filesystem roots, run sampling/elicitation requests, or follow OAuth discovery links. Bearer-authenticated and unauthenticated public endpoints are supported; interactive OAuth, private-network/stdio servers, background MCP tasks and write tools remain unsupported.

## Approval and access

Each connection and its tools are private to one creator/workspace, including against other platform owners. Listing, testing, approval, task execution and revocation recheck that owner's permissions. Management mutations require the Studio CSRF header. Credentials are encrypted using the existing application secret and omitted from listings, planner prompts and audit details. Credential echoes in definitions are rejected; literal echoes in returned text are removed. Keep `APP_SECRET` stable and back up the database. Revocation removes the stored credential and all tool approvals; previous task observations remain in history.

Only tools declaring `readOnlyHint: true`, without `destructiveHint: true`, and with supported schemas are eligible. These [annotations are untrusted provider claims](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), not enforcement of remote behavior. The human approval is separate and explicit: use trusted servers and credentials restricted to the intended read access. Tools and responses cannot expand a task's selected tool IDs or local permissions. A caller cannot recall data already sent to a provider.

Definitions are immutable after discovery. Before each invocation, Nexus lists the current tools and compares the exact approved name, description, schemas, annotations and execution settings. A change refuses the call; revoke and rediscover the connection to review the new definition. Each invocation also checks approval immediately before execution, every 500 ms while running, and before returning data. Completed task observations are reused instead of repeating the same read. A process failure before checkpointing a result can still cause a read to be repeated after recovery.

## Limits

- Public HTTPS only, normal certificate verification, fresh public-only DNS resolution pinned to one checked address, no redirects, cookies or proxy configuration. Endpoint query parameters and embedded credentials are refused.
- Ten active servers per owner/workspace, up to 100 discovered tools over four pages, eight approved tools per server and eight selected per task. One operation per user and two per application process; twelve starts per minute per owner/workspace. Concurrency/rate counters are process-local.
- Forty-five-second operation deadline; each HTTP/SDK request has a fifteen-second deadline. Requests are capped at 16 KiB, responses at 128 KiB including SSE chunks. Arguments are capped at 6,000 bytes; returned text at 6,000 characters with an explicit excerpt flag. Images, audio and linked/embedded resources are not fetched.
- Input and optional structured-output schemas use a bounded interpreter for basic objects, arrays, scalar types, required fields, additional properties, enums, constants, numeric/string/array bounds and anyOf/oneOf/allOf. References, regex patterns and other unsupported keywords are refused. Schema interpretation does not compile provider code or fetch references. Depth, node and evaluation-step bounds protect the server.
- Tool errors and malformed/unsupported structured output produce a failed observation. Provider error bodies are not exposed. The model must report missing evidence; successful execution alone does not establish answer correctness.

Use the optional **Test** control to supply reviewed JSON arguments directly. Ordinary task use is through the task builder. Revoke and recreate a connection to change credentials or endpoint, then update saved workflows that selected the previous tool IDs.

## Evidence

The protocol tests use real TLS sockets and the official MCP server, with only the test host's DNS route and trusted certificate authority substituted. Both JSON and SSE response modes pass. Tests cover sessions, private ownership, approval, encrypted credentials, changed definitions, invalid inputs, redirects, response limits, revocation during execution and task selection/duplicate suppression.

A browser test discovers and approves a tool, invokes it, then uses a real Qwen2.5 0.5B CPU planner to retrieve and report the tool's support-window value over real MCP/TLS. The model proposed a duplicate read; the application reused its recorded observation. This checks a narrow tool workflow, not general reasoning quality.

A separate [live Microsoft Learn run](../benchmarks/results/2026-11-29T17-10-27-622Z-mcp-smoke.json) discovered three supported documentation tools and performed an approved `microsoft_docs_search` call in **3.024 seconds**. The report records source hashes, definitions, arguments, response hash/length, returned links and truncation; provider text is omitted. Reproduce with:

```powershell
node scripts/test-postgres.mjs --script --import tsx benchmarks/coding/mcp-smoke.mjs
```

This uses a disposable local database and the provider's public documentation endpoint, without credentials. SERVER-OAH connectivity and production operation remain unverified. Direct database connectors, general web browsing, write-capable external tools and full multi-agent collaboration remain separate acceptance work.
