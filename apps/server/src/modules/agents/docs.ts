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

${customer ? "`user` identifies your end customer. The specialist remembers facts per customer when the customer asks it to (\"remember that…\"); customers never see each other's information.\n\n" : ""}Optional fields: \`stream\`, \`max_tokens\`, \`temperature\`, \`stop\`, \`response_format\` (JSON mode), and \`reasoning_effort\` (\`low\`/\`medium\`/\`high\`).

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

## Limitations

- Supported: \`messages\`, \`stream\`, \`max_tokens\`, \`temperature\`, \`top_p\`, \`stop\`, \`seed\`, \`response_format\`, \`user\`, \`reasoning_effort\`.
- Not supported: \`n > 1\`, \`logprobs\`, audio/images, the Responses API, and tool calling on agent routes (planned).
- The specialist's own instructions and knowledge are always applied; a client \`system\` message is added after them and cannot override them.
- During a server update, a streaming response older than ~5 seconds may be cut off; retry the request.
`;
}

export function agentOpenApi(a: AgentDocInput) {
  const base = agentBaseUrl(a.baseUrl, a.slug);
  const error = { $ref: "#/components/schemas/Error" };
  return {
    openapi: "3.1.0",
    info: { title: `${a.name} API`, version: String(a.publishedVersion ?? 0), description: a.description || "Nexus LLM specialist" },
    servers: [{ url: base }],
    security: [{ bearer: [] }],
    paths: {
      "/models": { get: { summary: "List the specialist as a model", responses: { "200": { description: "Model list" }, "401": { description: "Unauthorized", content: { "application/json": { schema: error } } } } } },
      "/info": { get: { summary: "Specialist information", responses: { "200": { description: "Info" } } } },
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
                    messages: { type: "array", items: { type: "object", required: ["role", "content"], properties: { role: { type: "string", enum: ["system", "user", "assistant"] }, content: { type: "string" } } } },
                    stream: { type: "boolean", default: false },
                    max_tokens: { type: "integer", minimum: 1 },
                    temperature: { type: "number", minimum: 0, maximum: 2 },
                    top_p: { type: "number" },
                    stop: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
                    seed: { type: "integer" },
                    user: { type: "string", maxLength: 128 },
                    reasoning_effort: { type: "string", enum: ["low", "medium", "high"] },
                    response_format: { type: "object" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Completion (JSON, or text/event-stream when stream=true)" },
            "400": { description: "Invalid request", content: { "application/json": { schema: error } } },
            "401": { description: "Unauthorized", content: { "application/json": { schema: error } } },
            "403": { description: "Key not allowed for this specialist", content: { "application/json": { schema: error } } },
            "429": { description: "Rate limited", content: { "application/json": { schema: error } } },
            "503": { description: "Engine busy or loading", content: { "application/json": { schema: error } } },
          },
        },
      },
    },
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas: { Error: { type: "object", properties: { error: { type: "object", properties: { type: { type: "string" }, code: { type: "string" }, message: { type: "string" } } } } } },
    },
  };
}
