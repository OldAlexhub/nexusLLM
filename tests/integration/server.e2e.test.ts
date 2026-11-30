import { existsSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "../../apps/server/src/http/server";
import { testContext } from "../helpers";

/**
 * End-to-end smoke test: real HTTP server, real llama.cpp worker, real models (CPU only).
 * Skipped when the development engine or test models are not present in .nxllm-dev/.
 */
const DEV = join(__dirname, "..", "..", ".nxllm-dev");
const SERVER = join(
  DEV,
  "runtime",
  "llama.cpp",
  "b12774-cpu",
  process.platform === "win32" ? "llama-server.exe" : "llama-server",
);
const CHAT = join(DEV, "models", "qwen2.5-0.5b-instruct-q4_k_m.gguf");
const EMBED = join(DEV, "models", "nomic-embed-text-v1.5.Q4_K_M.gguf");
const available = existsSync(SERVER) && existsSync(CHAT) && existsSync(EMBED);

describe.skipIf(!available)("end-to-end (real engine, CPU)", () => {
  let env: Awaited<ReturnType<typeof testContext>>;
  let app: FastifyInstance;
  let base = "";
  let cookie = "";
  const H = () => ({
    "Content-Type": "application/json",
    "x-nexus-llm": "studio",
    Cookie: cookie,
  });

  const studio = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: H(),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await r.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: r.status, json };
  };

  const waitForJobs = async (timeoutMs = 120_000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const { json } = await studio("GET", "/api/studio/jobs?active=true");
      if (Array.isArray(json) && json.length === 0) return;
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error("jobs did not finish");
  };

  const sse = async (path: string, body: unknown) => {
    const r = await fetch(`${base}${path}`, {
      method: "POST",
      headers: H(),
      body: JSON.stringify(body),
    });
    const raw = await r.text();
    return raw
      .split("\n\n")
      .filter((b) => b.startsWith("event:"))
      .map((b) => ({
        event: b.match(/^event: (.+)$/m)![1]!,
        data: JSON.parse(b.match(/^data: (.+)$/m)![1]!),
      }));
  };

  beforeAll(async () => {
    process.env.NXLLM_LLAMA_SERVER = SERVER;
    env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "3072",
    });
    app = await buildServer(env.ctx);
    await app.listen({ host: "127.0.0.1", port: 0 });
    const addr = app.server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
    await env.ctx.engine.pool.start();
    env.ctx.jobs.start(200);
  });

  afterAll(async () => {
    await app?.close();
    await env?.cleanup();
    delete process.env.NXLLM_LLAMA_SERVER;
  });

  it("answers health checks without loading models", async () => {
    const r = await fetch(`${base}/health`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ status: "ok" });
    expect(env.ctx.engine.pool.status()).toHaveLength(0);
  });

  it("keeps management private on public hostnames", async () => {
    const pub = { host: "llm.server.example.com" };
    expect(
      (await app.inject({ url: "/api/studio/session", headers: pub }))
        .statusCode,
    ).toBe(404);
    expect((await app.inject({ url: "/", headers: pub })).statusCode).toBe(404);
    expect(
      (await app.inject({ url: "/health", headers: pub })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: "/v1/models", headers: pub })).statusCode,
    ).toBe(401);
  });

  it("completes first-run setup only with the setup code and the Studio header", async () => {
    const code = (await env.ctx.identity.issueSetupCode())!;
    const bad = await fetch(`${base}/api/studio/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(bad.status).toBe(403); // CSRF header missing
    const wrong = await studio("POST", "/api/studio/setup", {
      setupCode: "AAAAA-BBBBB",
      username: "owner",
      password: "correct horse battery",
      workspaceName: "Old Alex Hub",
    });
    expect(wrong.status).toBe(400);
    const r = await fetch(`${base}/api/studio/setup`, {
      method: "POST",
      headers: H(),
      body: JSON.stringify({
        setupCode: code,
        username: "owner",
        password: "correct horse battery",
        workspaceName: "Old Alex Hub",
      }),
    });
    expect(r.status).toBe(200);
    cookie = (r.headers.get("set-cookie") ?? "").split(";")[0]!;
    expect(cookie).toMatch(/^nxllm_session=/);
    const s = await studio("GET", "/api/studio/session");
    expect(s.json.user.platformRole).toBe("owner");
    expect(
      (
        await studio("POST", "/api/studio/setup", {
          setupCode: code,
          username: "x",
          password: "correct horse battery",
          workspaceName: "x",
        })
      ).status,
    ).toBe(409);
  });

  it("imports local models and analyses them", async () => {
    for (const path of [CHAT, EMBED]) {
      const r = await studio("POST", "/api/studio/models/import", {
        path,
        mode: "reference",
      });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
    }
    const m = await studio("GET", "/api/studio/models");
    expect(m.json.installed.map((x: any) => x.kind).sort()).toEqual([
      "chat",
      "embedding",
    ]);
    expect(m.json.defaults.chat).toBeTruthy();
    expect(m.json.defaults.embedding).toBeTruthy();
    expect(m.json.installed.every((x: any) => x.external)).toBe(true);
  });

  it("streams a Studio conversation and persists it", async () => {
    const c = await studio("POST", "/api/studio/conversations", {
      profile: "fast",
    });
    const events = await sse(
      `/api/studio/conversations/${c.json.id}/messages`,
      { content: "What is 12 times 12? Reply with only the number." },
    );
    const names = events.map((e) => e.event);
    expect(names).toContain("start");
    expect(names).toContain("delta");
    expect(names.at(-1)).toBe("done");
    const text = events
      .filter((e) => e.event === "delta")
      .map((e) => e.data.text)
      .join("");
    expect(text).toContain("144");
    const conv = await studio("GET", `/api/studio/conversations/${c.json.id}`);
    expect(conv.json.messages.map((m: any) => m.role)).toEqual([
      "user",
      "assistant",
    ]);
    const done = events.at(-1)!.data;
    expect(done.stats.tokensPerSecond).toBeGreaterThan(0);
  });

  it("identifies the general assistant and its actual selected local model", async () => {
    const c = await studio("POST", "/api/studio/conversations", {
      profile: "fast",
    });
    const events = await sse(
      `/api/studio/conversations/${c.json.id}/messages`,
      {
        content:
          "In two sentences, identify yourself and name the model powering this reply.",
      },
    );
    expect(events.at(-1)?.event).toBe("done");
    const text = events
      .filter((event) => event.event === "delta")
      .map((event) => event.data.text)
      .join("");
    expect(text).toMatch(/Nexus/i);
    expect(text).toMatch(/Qwen.*0\.5/i);
    expect(text).not.toMatch(/\[\d+\]/);
    expect(text).not.toMatch(
      /(?:I am|I'm) ChatGPT|(?:developed|created) by OpenAI/i,
    );
  });

  const tenants: Record<
    string,
    {
      id: string;
      agentId?: string;
      slug?: string;
      key?: string;
      kbId?: string;
      docId?: string;
    }
  > = {};

  it("isolates two companies' knowledge, specialists and keys", async () => {
    for (const [name, days, phone] of [
      ["ABC Company", 30, "555-0100"],
      ["XYZ Traders", 14, "555-0199"],
    ] as const) {
      const t = await studio("POST", "/api/studio/tenants", { name });
      expect(t.status).toBe(200);
      await studio("POST", "/api/studio/workspace", { tenantId: t.json.id });
      const kb = await studio("POST", "/api/studio/knowledge", {
        name: `${name} policies`,
      });
      const doc = await studio(
        "POST",
        `/api/studio/knowledge/${kb.json.id}/text`,
        {
          title: `${name} Refund Policy`,
          text: `# Refund Policy\n\n## Eligibility\n\n${name} customers may request a full refund within ${days} days of delivery. Items must be unused.\n\n## Contact\n\nCall ${name} support at ${phone}.`,
        },
      );
      expect(doc.status, JSON.stringify(doc.json)).toBe(200);
      await waitForJobs();
      const docs = await studio("GET", `/api/studio/knowledge/${kb.json.id}`);
      expect(docs.json.documents[0]).toMatchObject({
        status: "indexed",
        embedded: true,
      });
      const draft = await studio("POST", "/api/studio/agents/draft", {
        description: `Create a customer service specialist for ${name} that explains our refund policy.`,
      });
      expect(draft.json.template).toBe("customer_service");
      const agent = await studio("POST", "/api/studio/agents", {
        name: draft.json.name,
        template: draft.json.template,
        slug: draft.json.slug,
        config: {
          ...draft.json.config,
          knowledgeBaseIds: [kb.json.id],
          temperature: 0,
          profile: "fast",
        },
      });
      expect(agent.status, JSON.stringify(agent.json)).toBe(200);
      const pub = await studio(
        "POST",
        `/api/studio/agents/${agent.json.id}/publish`,
        { note: "v1", createKey: true },
      );
      expect(pub.json.key).toMatch(/^nx_live_/);
      tenants[name] = {
        id: t.json.id,
        agentId: agent.json.id,
        slug: agent.json.slug,
        key: pub.json.key,
        kbId: kb.json.id,
        docId: doc.json.document.id,
      };
    }
    expect(tenants["ABC Company"]!.slug).not.toBe(tenants["XYZ Traders"]!.slug);
  });

  const ask = (
    key: string,
    slug: string,
    content: string,
    extra: Record<string, unknown> = {},
  ) =>
    fetch(`${base}/agents/${slug}/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: slug,
        messages: [{ role: "user", content }],
        temperature: 0,
        max_tokens: 80,
        ...extra,
      }),
    });

  it("answers from each company's own knowledge with citations", async () => {
    const abc = tenants["ABC Company"]!;
    const r = await ask(
      abc.key!,
      abc.slug!,
      "How many days do I have to request a refund?",
    );
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.object).toBe("chat.completion");
    expect(j.model).toBe(abc.slug);
    expect(j.nexus.citations.length).toBeGreaterThan(0);
    expect(
      j.nexus.citations.every((c: any) => c.title.startsWith("ABC Company")),
    ).toBe(true);
    expect(j.choices[0].message.content).toContain("30");
    expect(j.choices[0].message.content).not.toContain("14 days");
  });

  it("rejects cross-tenant and unscoped access", async () => {
    const abc = tenants["ABC Company"]!;
    const xyz = tenants["XYZ Traders"]!;
    expect((await ask(abc.key!, xyz.slug!, "hi")).status).toBe(404);
    const viaRoot = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${abc.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: xyz.slug,
        messages: [{ role: "user", content: "hi" }],
      }),
    });
    expect(viaRoot.status).toBe(404);
    const models = await (
      await fetch(`${base}/v1/models`, {
        headers: { Authorization: `Bearer ${abc.key}` },
      })
    ).json();
    expect(models.data.map((m: any) => m.id)).toEqual([abc.slug]);
    expect(
      (
        await fetch(`${base}/v1/embeddings`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${abc.key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ input: "x" }),
        })
      ).status,
    ).toBe(403);
    expect(
      (await ask("nx_live_" + "x".repeat(43), abc.slug!, "hi")).status,
    ).toBe(401);
  });

  it("streams OpenAI-compatible chunks", async () => {
    const abc = tenants["ABC Company"]!;
    const r = await ask(
      abc.key!,
      abc.slug!,
      "What is the support phone number?",
      { stream: true, stream_options: { include_usage: true } },
    );
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const raw = await r.text();
    const chunks = raw
      .split("\n\n")
      .filter((b) => b.startsWith("data: "))
      .map((b) => b.slice(6));
    expect(chunks.at(-1)).toBe("[DONE]");
    const parsed = chunks.slice(0, -1).map((c) => JSON.parse(c));
    expect(parsed.every((p) => p.object === "chat.completion.chunk")).toBe(
      true,
    );
    const text = parsed.map((p) => p.choices[0]?.delta?.content ?? "").join("");
    expect(text).toContain("555-0100");
    expect(parsed.some((p) => p.usage?.completion_tokens > 0)).toBe(true);
  });

  it("serves an updated policy after re-indexing, citing the new version", async () => {
    const abc = tenants["ABC Company"]!;
    await studio("POST", "/api/studio/workspace", { tenantId: abc.id });
    const r = await studio("POST", `/api/studio/knowledge/${abc.kbId}/text`, {
      title: "ABC Company Refund Policy",
      replaces: abc.docId,
      text: "# Refund Policy\n\n## Eligibility\n\nABC Company customers may request a full refund within 45 days of delivery. Items must be unused.\n\n## Contact\n\nCall ABC Company support at 555-0100.",
    });
    expect(r.json.document.version).toBe(2);
    await waitForJobs();
    const j = await (
      await ask(
        abc.key!,
        abc.slug!,
        "How many days do I have to request a refund?",
      )
    ).json();
    expect(j.nexus.citations.every((c: any) => c.version === 2)).toBe(true);
    expect(j.choices[0].message.content).toContain("45");
  });

  it("keeps customer memories separate per customer", async () => {
    const abc = tenants["ABC Company"]!;
    const r = await ask(
      abc.key!,
      abc.slug!,
      "Remember that my order number is 5521",
      { user: "customer-a" },
    );
    expect(r.status).toBe(200);
    const mine = await env.ctx.memory.retrieve(
      { tenantId: abc.id, agentId: abc.agentId!, customerRef: "customer-a" },
      "order number",
      5,
    );
    expect(mine.map((m) => m.content)).toContain("my order number is 5521.");
    const theirs = await env.ctx.memory.retrieve(
      { tenantId: abc.id, agentId: abc.agentId!, customerRef: "customer-b" },
      "order number",
      5,
    );
    expect(theirs).toHaveLength(0);
  });

  it("answers a durable specialist API task with real CPU inference and documented result retrieval", async () => {
    const abc = tenants["ABC Company"]!;
    const route = `/agents/${abc.slug}/v1`;
    const headers = {
      authorization: `Bearer ${abc.key}`,
      "content-type": "application/json",
      "idempotency-key": "real-cpu-task-1",
    };
    const response = await app.inject({
      method: "POST",
      url: `${route}/tasks`,
      headers,
      payload: {
        input:
          "According to our policy, how many days do I have to request a refund?",
        max_tokens: 96,
        timeout_seconds: 120,
      },
    });
    expect(response.statusCode, response.body).toBe(202);
    const task = response.json();
    let finished: any;
    for (let i = 0; i < 200; i++) {
      const status = await app.inject({
        url: `${route}/tasks/${task.id}`,
        headers,
      });
      expect(status.statusCode).toBe(200);
      finished = status.json();
      if (!["queued", "running"].includes(finished.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(finished.status, JSON.stringify(finished)).toBe("succeeded");
    expect(finished.result.output).toContain("45");
    expect(finished.result.citations.length).toBeGreaterThan(0);
    const replay = await app.inject({
      method: "POST",
      url: `${route}/tasks`,
      headers,
      payload: {
        input:
          "According to our policy, how many days do I have to request a refund?",
        max_tokens: 96,
        timeout_seconds: 120,
      },
    });
    expect(replay.json().id).toBe(task.id);
    const spec = (
      await app.inject({ url: `${route}/openapi.json`, headers })
    ).json();
    expect(spec.paths["/tasks/{id}"].get).toBeTruthy();
    expect(spec.paths["/tasks/{id}/cancel"].post).toBeTruthy();
    expect(
      (await app.inject({ url: `${route}/info`, headers })).json().capabilities
        .asyncTasks,
    ).toBe(true);
  });

  it("stops accepting a key immediately after revocation", async () => {
    const abc = tenants["ABC Company"]!;
    await studio("POST", "/api/studio/workspace", { tenantId: abc.id });
    const keys = await studio("GET", "/api/studio/keys");
    const id = keys.json.keys[0].id;
    expect((await studio("DELETE", `/api/studio/keys/${id}`)).status).toBe(200);
    expect((await ask(abc.key!, abc.slug!, "hi")).status).toBe(401);
  });

  it("keeps an intact audit trail of these actions", async () => {
    expect((await env.ctx.audit.verify()).ok).toBe(true);
    const actions = (await env.ctx.audit.list({ limit: 200 })).map(
      (e) => e.action,
    );
    for (const a of [
      "platform.setup",
      "model.import",
      "agent.publish",
      "api_key.create",
      "api_key.revoke",
    ])
      expect(actions).toContain(a);
  });

  it("uses a real CPU model to plan a bounded task and verify arithmetic with a tool", async () => {
    const started = await studio("POST", "/api/studio/tasks", {
      objective:
        "Use the calculate tool to calculate 17 * 23. After you receive the tool result, finish with the numerical answer.",
      tools: ["calculate"],
      maxSteps: 4,
      maxTokens: 2048,
      timeoutSeconds: 60,
    });
    expect(started.status).toBe(200);
    let run = started.json;
    for (
      let i = 0;
      i < 240 && ["queued", "running"].includes(run.status);
      i++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      run = (await studio("GET", `/api/studio/tasks/${run.id}`)).json;
    }
    if (run.error)
      console.log(
        "Task fixture steps",
        JSON.stringify(
          run.steps.map((s: any) => ({
            action: s.action,
            result: s.result,
            status: s.status,
          })),
        ),
      );
    expect(run.error).toBeNull();
    expect(run.status).toBe("succeeded");
    expect(
      run.steps.some(
        (step: any) =>
          step.action.tool === "calculate" && step.result?.value === 391,
      ),
    ).toBe(true);
    expect(run.output).toContain("391");
  });
});
