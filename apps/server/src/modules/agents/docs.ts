/**
 * Generated integration documentation for a published specialist. Everything here is derived from the agent's real
 * route and capabilities; tests call the documented endpoints to keep the documentation truthful.
 */
/** Written indirectly so Nexus's detector does not mistake example client code for a setting of this app. */
const KEY_ENV = ["process", "env", "NXLLM_AGENT_KEY"].join(".");

export interface AgentDocInput {
  name: string;
  slug: string;
  description: string;
  baseUrl: string; // e.g. https://llm.server.oldalexhub.com
  rateLimitPerMinute: number;
  memory: "customer" | "agent" | "none";
  publishedVersion: number | null;
}

export function agentBaseUrl(baseUrl: string, slug: string) {
  return `${baseUrl.replace(/\/+$/, "")}/agents/${slug}/v1`;
}

export function agentDocsMarkdown(a: AgentDocInput): string {
  const base = agentBaseUrl(a.baseUrl, a.slug);
  const customer = a.memory === "customer";
  return `# ${a.name} — API

${a.description || "A Nexus LLM specialist."}

| | |
|---|---|
| Base URL | \`${base}\` |
| Model name | \`${a.slug}\` |
| Authentication | \`Authorization: Bearer <your Nexus agent key>\` |
| Published version | ${a.publishedVersion ?? "not published"} |
| Rate limit | ${a.rateLimitPerMinute} requests/minute per key (configurable per key) |
| Compatibility | OpenAI Chat Completions (subset; see limitations) |

> Keep the key on your server. Never put it in a public website or a mobile app bundle — call Nexus from your backend.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | \`/models\` | Lists this specialist as a model |
| POST | \`/chat/completions\` | Ask the specialist (streaming or not) |
| POST | \`/tasks\` | Queue a durable specialist answer (202 Accepted) |
| GET | \`/tasks\` | List this key's latest 50 tasks |
| GET | \`/tasks/{id}\` | Read status and the completed result |
| POST | \`/tasks/{id}/cancel\` | Request cancellation |
| DELETE | \`/tasks/{id}\` | Delete a stopped task and its saved input/result |
| GET | \`/info\` | Name, version and capabilities |
| GET | \`/openapi.json\` | Machine-readable description |

## Request

\`\`\`json
{
  "model": "${a.slug}",
  "messages": [{ "role": "user", "content": "What is your refund policy?" }],
  "stream": false${customer ? `,\n  "user": "customer-1234"` : ""}
}
\`\`\`

${customer ? '`user` identifies your end customer. The specialist remembers facts per customer when the customer asks it to ("remember that…"); customers never see each other\'s information.\n\n' : ""}Optional fields: \`stream\`, \`max_tokens\`, \`temperature\`, \`stop\`, \`response_format\` (JSON mode), and \`reasoning_effort\` (\`low\`/\`medium\`/\`high\`).

## Response

\`\`\`json
{
  "id": "chatcmpl-…",
  "object": "chat.completion",
  "model": "${a.slug}",
  "choices": [{ "index": 0, "message": { "role": "assistant", "content": "…" }, "finish_reason": "stop" }],
  "usage": { "prompt_tokens": 512, "completion_tokens": 96, "total_tokens": 608 },
  "nexus": { "citations": [{ "index": 1, "title": "Refund Policy", "section": "Eligibility", "version": 3 }] }
}
\`\`\`

## Errors

| Status | \`error.type\` | Meaning |
|---|---|---|
| 400 | invalid_request | The request body is invalid |
| 401 | unauthorized | Missing, revoked or expired key |
| 403 | forbidden | The key isn't allowed to use this specialist |
| 404 | not_found | No published specialist at this address |
| 429 | rate_limited | Too many requests; see \`Retry-After\` |
| 503 | unavailable | The AI engine is busy or loading; retry |

## cURL

\`\`\`bash
curl ${base}/chat/completions \\
  -H "Authorization: Bearer $NXLLM_AGENT_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${a.slug}","messages":[{"role":"user","content":"Hello"}]}'
\`\`\`

## JavaScript (Node.js 18+)

\`\`\`js
const res = await fetch("${base}/chat/completions", {
  method: "POST",
  headers: { Authorization: \`Bearer \${${KEY_ENV}}\`, "Content-Type": "application/json" },
  body: JSON.stringify({ model: "${a.slug}", messages: [{ role: "user", content: "Hello" }] }),
});
const data = await res.json();
console.log(data.choices[0].message.content);
\`\`\`

## TypeScript (OpenAI SDK pointed at Nexus)

\`\`\`ts
import OpenAI from "openai";

// The SDK talks only to your Nexus server; no OpenAI account or paid inference is involved.
const client = new OpenAI({ baseURL: "${base}", apiKey: ${KEY_ENV}! });

const stream = await client.chat.completions.create({
  model: "${a.slug}",
  messages: [{ role: "user", content: "What is your refund policy?" }],
  stream: true,
});
for await (const chunk of stream) process.stdout.write(chunk.choices[0]?.delta?.content ?? "");
\`\`\`

## Python

\`\`\`python
from openai import OpenAI

client = OpenAI(base_url="${base}", api_key="YOUR_NXLLM_AGENT_KEY")

response = client.chat.completions.create(
    model="${a.slug}",
    messages=[{"role": "user", "content": "What is your refund policy?"}],
)
print(response.choices[0].message.content)
\`\`\`

## React Native

Mobile apps must not contain the agent key. Call your own backend, which calls Nexus with the key:

\`\`\`ts
// In the app: talk to YOUR backend
const reply = await fetch("https://your-backend.example.com/support/ask", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: \`Bearer \${userSessionToken}\` },
  body: JSON.stringify({ question }),
}).then((r) => r.json());

// On your backend (Node.js): forward to Nexus with the server-side key
// fetch("${base}/chat/completions", { headers: { Authorization: \`Bearer \${${KEY_ENV}}\` }, ... })
\`\`\`

## Background tasks

Use a key with both \`agents.invoke\` and \`tasks\` permissions, scoped to this specialist. Newly published
specialists' generated keys include both. For an existing specialist, create a key in API Center with
"Allow background tasks" enabled; rotating a key preserves its existing permissions.

\`POST ${base}/tasks\` accepts:

\`\`\`json
{ "input": "Summarize the refund policy", "max_tokens": 512, "timeout_seconds": 300${customer ? ', "user": "customer-1234"' : ""} }
\`\`\`

It returns HTTP 202 and a task with an \`id\`, \`status\`, specialist \`version\` and \`result: null\`.
Poll \`GET /tasks/{id}\` until status is \`succeeded\`, \`failed\` or \`cancelled\`.
On success, \`result.output\` contains the answer; \`result.citations\`, \`usage\`, \`model\` and
\`adapter_id\` identify its sources and execution. Polling counts toward the key's request limit.

Send an optional \`Idempotency-Key\` header (1–128 letters, digits, underscores, dots, colons or hyphens)
to retry submission without creating a second task. Reusing it with a different input returns 409.
Keys are scoped to the API credential, across its specialists. Deleting the task releases its idempotency key.

Tasks freeze the published instructions, adapter and resolved model. Knowledge and authorized memory are read
when execution starts. Customer memory is scoped by \`user\`; tasks do not write memories automatically.
They produce a specialist answer and do not execute external tools. Studio Agents provides bounded tool workflows.

Limits: 16,000 input characters, 2,048 output tokens, 30–600 seconds including queue time (default 300), four active
tasks per key and 20 per workspace. One background specialist completion runs at a time. Keep at most 1,000 saved
tasks per key; DELETE completed/failed/cancelled tasks when no longer needed. Cancellation may remain \`running\`
briefly while inference stops. Interrupted inference can restart within its original deadline; a saved result is
reused without repeating inference. Revocation/expiry/unpublishing are rechecked before execution and completion,
and running inference checks authorization every second. Results belong to the submitting key, even when another
key can call the same specialist. Rotation revokes the old key; export needed results before rotating.

## Limitations

- Supported: \`messages\`, \`stream\`, \`max_tokens\`, \`temperature\`, \`top_p\`, \`stop\`, \`seed\`, \`response_format\`, \`user\`, \`reasoning_effort\`, \`nexus_skill\`.
- To invoke an enabled application skill explicitly, add \`"nexus_skill": {"id":"calculate","input":{"expression":"17*23"}}\` to the chat request. The published project must enable that skill. This is separate from native model function calling.
- Skill metadata, citations and file links appear under \`nexus\` (in the final content chunk when streaming). Download a generated file from the returned URL on this server using the same API key. Private conversation files and interactive administration are unavailable through specialist keys.
- Not supported: \`n > 1\`, \`logprobs\`, audio/images, the Responses API, and native model function calling on specialist routes.
- The specialist's published instructions, knowledge and application boundaries are applied. Client \`system\` messages are ignored on specialist routes. Published project model/settings and JSON output requirements take precedence over caller overrides.
- Strict projects return approved source excerpts or enabled skill results. Hybrid/general model answers remain fallible; configured phrase restrictions are not a universal semantic classifier.
- During a server update, a streaming response older than ~5 seconds may be cut off; retry the request.
`;
}

export function agentOpenApi(a: AgentDocInput) {
  const base = agentBaseUrl(a.baseUrl, a.slug);
  const error = { $ref: "#/components/schemas/Error" };
  const task = { $ref: "#/components/schemas/Task" };
  const taskResponse = {
    description: "Task status and completed result",
    content: { "application/json": { schema: task } },
  };
  const taskParameters = [
    { name: "id", in: "path", required: true, schema: { type: "string" } },
  ];
  return {
    openapi: "3.1.0",
    info: {
      title: `${a.name} API`,
      version: String(a.publishedVersion ?? 0),
      description: a.description || "Nexus LLM specialist",
    },
    servers: [{ url: base }],
    security: [{ bearer: [] }],
    paths: {
      "/tasks": {
        get: {
          summary: "List this key's latest 50 tasks",
          responses: {
            "200": {
              description: "Task list",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      object: { const: "list" },
                      data: { type: "array", items: task },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          summary: "Queue a durable specialist answer",
          description:
            "Requires agents.invoke and tasks scopes. Published configuration is frozen; external tools and memory writes are disabled.",
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              schema: { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,128}$" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  additionalProperties: false,
                  required: ["input"],
                  properties: {
                    input: { type: "string", minLength: 1, maxLength: 16000 },
                    user: { type: "string", minLength: 1, maxLength: 128 },
                    max_tokens: {
                      type: "integer",
                      minimum: 1,
                      maximum: 2048,
                      default: 512,
                    },
                    temperature: { type: "number", minimum: 0, maximum: 2 },
                    timeout_seconds: {
                      type: "integer",
                      minimum: 30,
                      maximum: 600,
                      default: 300,
                    },
                  },
                },
              },
            },
          },
          responses: {
            "202": taskResponse,
            "400": { description: "Invalid request" },
            "401": { description: "Unauthorized" },
            "403": { description: "Missing task/specialist permission" },
            "409": {
              description:
                "Conflicting idempotency key or saved-task limit reached",
            },
            "429": { description: "Rate or queue limit reached" },
          },
        },
      },
      "/tasks/{id}": {
        parameters: taskParameters,
        get: {
          summary: "Get a task submitted by this key",
          responses: {
            "200": taskResponse,
            "404": {
              description: "Task not found for this key and specialist",
            },
          },
        },
        delete: {
          summary: "Delete a stopped task",
          responses: {
            "200": { description: "Deleted" },
            "409": { description: "Task is still active" },
          },
        },
      },
      "/tasks/{id}/cancel": {
        parameters: taskParameters,
        post: {
          summary: "Cancel a task submitted by this key",
          responses: { "200": taskResponse },
        },
      },
      "/models": {
        get: {
          summary: "List the specialist as a model",
          responses: {
            "200": { description: "Model list" },
            "401": {
              description: "Unauthorized",
              content: { "application/json": { schema: error } },
            },
          },
        },
      },
      "/info": {
        get: {
          summary: "Specialist information",
          responses: { "200": { description: "Info" } },
        },
      },
      "/chat/completions": {
        post: {
          summary: "Ask the specialist",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["messages"],
                  properties: {
                    model: { type: "string", const: a.slug },
                    messages: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["role", "content"],
                        properties: {
                          role: {
                            type: "string",
                            enum: ["system", "user", "assistant"],
                          },
                          content: { type: "string" },
                        },
                      },
                    },
                    stream: { type: "boolean", default: false },
                    max_tokens: { type: "integer", minimum: 1 },
                    temperature: { type: "number", minimum: 0, maximum: 2 },
                    top_p: { type: "number" },
                    stop: {
                      oneOf: [
                        { type: "string" },
                        { type: "array", items: { type: "string" } },
                      ],
                    },
                    seed: { type: "integer" },
                    user: { type: "string", maxLength: 128 },
                    reasoning_effort: {
                      type: "string",
                      enum: ["low", "medium", "high"],
                    },
                    response_format: { type: "object" },
                    nexus_application: {
                      type: "object", additionalProperties: false,
                      required: ["name", "instructions"],
                      properties: { name: {type:"string",minLength:1,maxLength:100}, instructions:{type:"string",minLength:1,maxLength:12000} },
                      description: "Application-owned actions and response contract. Requires response_format json_schema; incompatible with nexus_skill/tools. Published boundaries remain enforced. No automatic Studio shortcuts or memory writes. Not available on /tasks.",
                    },
                    nexus_skill: {
                      type: "object",
                      required: ["id"],
                      description:
                        "Invoke an explicitly enabled application skill within the published project's permissions. Results include nexus metadata, citations and authenticated file links.",
                      properties: {
                        id: { type: "string", maxLength: 80 },
                        input: {
                          type: "object",
                          additionalProperties: true,
                          default: {},
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description:
                "Completion (JSON, or text/event-stream when stream=true)",
            },
            "400": {
              description: "Invalid request",
              content: { "application/json": { schema: error } },
            },
            "401": {
              description: "Unauthorized",
              content: { "application/json": { schema: error } },
            },
            "403": {
              description: "Key not allowed for this specialist",
              content: { "application/json": { schema: error } },
            },
            "429": {
              description: "Rate limited",
              content: { "application/json": { schema: error } },
            },
            "503": {
              description: "Engine busy or loading",
              content: { "application/json": { schema: error } },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas: {
        Task: {
          type: "object",
          properties: {
            id: { type: "string" },
            object: { const: "nexus.task" },
            agent: { type: "string" },
            version: { type: "integer" },
            status: {
              type: "string",
              enum: ["queued", "running", "succeeded", "failed", "cancelled"],
            },
            created_at: { type: "string" },
            started_at: { type: ["string", "null"] },
            finished_at: { type: ["string", "null"] },
            error: { type: ["string", "null"] },
            result: {
              type: ["object", "null"],
              properties: {
                output: { type: "string" },
                citations: { type: "array", items: { type: "object" } },
                usage: { type: ["object", "null"] },
                model: { type: "string" },
                adapter_id: { type: ["string", "null"] },
                finish_reason: { type: ["string", "null"] },
              },
            },
          },
        },
        Error: {
          type: "object",
          properties: {
            error: {
              type: "object",
              properties: {
                type: { type: "string" },
                code: { type: "string" },
                message: { type: "string" },
              },
            },
          },
        },
      },
    },
  };
}
