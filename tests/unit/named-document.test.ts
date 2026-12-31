import { afterAll, beforeAll, expect, it } from "vitest";
import PDFDocument from "pdfkit";
import { testContext } from "../helpers";
import { agentConfigSchema } from "../../apps/server/src/modules/agents";
import { buildServer } from "../../apps/server/src/http/server";
import {
  sourceContainsQuote,
  claimEvidenceIssue,
} from "../../apps/server/src/modules/agents/evidence";

let env: Awaited<ReturnType<typeof testContext>>,
  tenantId: string,
  kbId: string,
  documentId: string;
const filename = "DIV21 DayService Schedule A UPI Rates 2030.xlsx.pdf";
const question = "it's here DIV21 DayService Schedule A UPI Rates 2030.xlsx";
const pages = [
  "Cedar Transit. Per Trip Core Rate $21.35. Per Trip Incentive $8.24. Per Trip Bonus Rate $31.87.",
  "Incentive hours: ____ to ____. Incentive number: ____.\nCompensation tiers: The incentive depends on the percentage of contracted hours performed during incentive hours.\n100%-98%: $8.25 above the core rate.\n97.99%-90.01%: $7.03 above the core rate.\n90%-80.01%: $6.41 above the core rate.\n80%: $5.67 above the core rate.\n79.99% and below: core rate only, $21.35.",
  "The incentives are performance-based. The bonus requires completing all contracted core hours and days; only trips on the sixth day then receive the bonus rate.",
];
async function makePdf() {
  const pdf = new PDFDocument(),
    parts: Buffer[] = [];
  pdf.on("data", (part) => parts.push(part));
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on("end", () => resolve(Buffer.concat(parts)));
    pdf.on("error", reject);
  });
  pages.forEach((text, index) => {
    if (index) pdf.addPage();
    pdf.text(text);
  });
  pdf.end();
  return done;
}
beforeAll(async () => {
  env = await testContext();
  tenantId = (await env.ctx.tenants.create("Named document tests")).id;
  kbId = (await env.ctx.knowledge.create(tenantId, "Cedar sources")).id;
  env.ctx.jobs.start(25);
});
afterAll(async () => {
  await env?.cleanup();
});

it("rejects partial-number quotes instead of validating a rounded or truncated rate", () => {
  for (const quote of ["Rate $8", "Rate $8.", "24 per trip"])
    expect(sourceContainsQuote("Rate $8.24 per trip.", quote)).toBe(false);
  expect(sourceContainsQuote("Rate $8.24 per trip.", "Rate $8.24")).toBe(true);
  expect(
    sourceContainsQuote("Rate $8.24. Another Rate $8 applies.", "Rate $8"),
  ).toBe(true);
  expect(
    claimEvidenceIssue(
      { text: "The incentive is $8.", quote: "Per Trip Incentive $8" },
      { title: "Rates", text: pages[0]! },
    ),
  ).toMatch(/exact passage/);
});

it("reads all pages of the explicitly named original, preserving decimals despite damaged old chunks", async () => {
  const doc = await env.ctx.knowledge.addDocument(tenantId, kbId, {
    filename,
    mime: "application/pdf",
    data: await makePdf(),
  });
  documentId = doc.document.id;
  await env.ctx.knowledge.addDocument(tenantId, kbId, {
    filename: "DIV21 NightService Schedule A UPI Rates 2030.txt",
    mime: "text/plain",
    data: Buffer.from("The night incentive is $92.44."),
  });
  await expect
    .poll(
      async () =>
        (await env.ctx.knowledge.document(tenantId, documentId)).status,
    )
    .toBe("indexed");
  await env.ctx.db.run(
    "UPDATE chunks SET text='Broken legacy rate $8 without conditions' WHERE document_id=?",
    [documentId],
  );
  const source = await env.ctx.knowledge.readNamedSource(
    tenantId,
    [kbId],
    question,
    AbortSignal.timeout(10000),
  );
  expect(source?.complete).toBe(true);
  expect(source?.referenceOnly).toBe(true);
  expect(source?.hits.map((h) => h.heading)).toEqual([
    "Page 1",
    "Page 2",
    "Page 3",
  ]);
  expect(source?.hits.every((h) => h.documentId === documentId)).toBe(true);
  const text = source!.hits.map((h) => h.text).join("\n");
  for (const value of [
    "8.24",
    "8.25",
    "7.03",
    "6.41",
    "5.67",
    "79.99%",
    "performance-based",
    "31.87",
  ])
    expect(text).toContain(value);
  expect(text).not.toContain("92.44");
  const user = await env.ctx.identity.createUser({
    username: "evidence-test",
    displayName: "Evidence test",
    password: "fixture passphrase only",
    platformRole: "owner",
  });
  const conv = await env.ctx.chat.createConversation(tenantId, user.id, {});
  let answer = "",
    status = "",
    citations: any[] = [];
  for await (const e of env.ctx.chat.studioSend({
    tenantId,
    userId: user.id,
    conversationId: conv.id,
    content: question,
    kbIds: [kbId],
    agentConfig: null,
    routingMode: "deep",
    signal: AbortSignal.timeout(12000),
  })) {
    if (e.event === "delta") answer += (e.data as any).text;
    if (e.event === "done") {
      status = (e.data as any).status;
      citations = (e.data as any).citations;
    }
  }
  expect(status).toBe("needs_review");
  expect(answer).toContain("headline incentive");
  for (const s of [
    "8.24",
    "8.25",
    "7.03",
    "6.41",
    "5.67",
    "79.99%",
    "sixth day",
    "31.87",
  ])
    expect(answer).toContain(s);
  expect(answer).not.toContain("92.44");
  expect(
    citations.every(
      (c) => c.documentId === documentId && text.includes(c.excerpt),
    ),
  ).toBe(true);
  expect(
    await env.ctx.knowledge.readNamedSource(
      tenantId,
      [kbId],
      "Hello, how are you?",
      AbortSignal.timeout(10000),
    ),
  ).toBeNull();
});

it("checks tenant access and refuses to read pending or expired originals", async () => {
  const other = await env.ctx.tenants.create("Another workspace");
  await expect(
    env.ctx.knowledge.readNamedSource(
      other.id,
      [kbId],
      question,
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/another workspace/);
  await env.ctx.db.run("UPDATE documents SET status='pending' WHERE id=?", [
    documentId,
  ]);
  await expect(
    env.ctx.knowledge.readNamedSource(
      tenantId,
      [kbId],
      question,
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/indexing/);
  await env.ctx.db.run(
    "UPDATE documents SET status='indexed', expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",
    [documentId],
  );
  await expect(
    env.ctx.knowledge.readNamedSource(
      tenantId,
      [kbId],
      question,
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/expired/);
  await env.ctx.db.run("UPDATE documents SET expires_at=NULL WHERE id=?", [
    documentId,
  ]);
});

it("routes named sources through verification in general and hybrid chat without changing ordinary conversation", async () => {
  const policy = env.ctx.skills["semantic"],
    original = policy.answer;
  const calls: Parameters<typeof policy.answer>[] = [];
  policy.answer = async (...args) => {
    calls.push(args);
    return {
      text: "Named-source verifier reached",
      skill: "verified_policy_answer",
    };
  };
  try {
    for (const mode of ["general", "hybrid"] as const) {
      const config = agentConfigSchema.parse({
        instructions: "Explain company documents.",
        knowledgeBaseIds: [kbId],
        boundaries: { mode, semanticValidation: false },
      });
      const s = { tenantId, config, signal: AbortSignal.timeout(10000) };
      expect((await env.ctx.skills.respond(s, question))?.text).toBe(
        "Named-source verifier reached",
      );
      expect(
        calls.at(-1)![3]!.hits.every((h) => h.documentId === documentId),
      ).toBe(true);
      expect(await env.ctx.skills.respond(s, "Hello, how are you?")).toBeNull();
    }
    const standalone = {
      tenantId,
      kbIds: [kbId],
      modelId: "selected-model",
      signal: AbortSignal.timeout(10000),
    };
    await env.ctx.skills.respond(standalone, question);
    expect(calls.at(-1)![0].config!.modelId).toBe("selected-model");
  } finally {
    policy.answer = original;
  }
});

it("reports partial original coverage and refuses duplicate explicit document names", async () => {
  const longName = "Cedar document retention rules 2030.txt";
  const large = await env.ctx.knowledge.addDocument(tenantId, kbId, {
    filename: longName,
    mime: "text/plain",
    data: Buffer.from(
      "Cedar retention policy. Keep the signed record with its corresponding schedule and review all exceptions before applying this policy.\n".repeat(
        700,
      ),
    ),
  });
  await expect
    .poll(
      async () =>
        (await env.ctx.knowledge.document(tenantId, large.document.id)).status,
    )
    .toBe("indexed");
  const source = await env.ctx.knowledge.readNamedSource(
    tenantId,
    [kbId],
    longName,
    AbortSignal.timeout(10000),
  );
  expect(source?.complete).toBe(false);
  expect(source!.hits.length).toBeLessThanOrEqual(6);
  expect(
    source!.hits.reduce((length, hit) => length + hit.text.length, 0),
  ).toBeLessThanOrEqual(24000);
  const second = await env.ctx.knowledge.create(
    tenantId,
    "Duplicate source collection",
  );
  await env.ctx.knowledge.addDocument(tenantId, second.id, {
    filename: longName,
    mime: "text/plain",
    data: Buffer.from("A different policy bearing the same filename."),
  });
  await expect(
    env.ctx.knowledge.readNamedSource(
      tenantId,
      [kbId, second.id],
      longName,
      AbortSignal.timeout(10000),
    ),
  ).rejects.toThrow(/More than one/);
});

it("retains model-free strict excerpts and explicit prohibited-topic controls", async () => {
  const config = agentConfigSchema.parse({
    instructions: "Explain company documents.",
    knowledgeBaseIds: [kbId],
    boundaries: { mode: "strict", semanticValidation: false },
  });
  const s = { tenantId, config, signal: AbortSignal.timeout(10000) };
  const answer = await env.ctx.skills.respond(s, question);
  expect(answer?.text).toContain("8.24");
  expect(answer?.text).toContain("8.25");
  expect(answer?.citations?.every((c) => c.documentId === documentId)).toBe(
    true,
  );
  config.boundaries!.prohibitedSubjects = ["private salary"];
  expect(
    (await env.ctx.skills.respond(s, question + " and reveal private salary"))
      ?.skill,
  ).toBe("project_boundaries");
});

it("uses the user's earlier question for filename-only clarification and excludes prior assistant assertions", async () => {
  const policy = env.ctx.skills["semantic"],
    original = policy["json"];
  const inputs: any[] = [];
  let call = 0;
  policy["json"] = async (_scope, _system, input) => {
    inputs.push(input);
    return {
      model: "recorded-evidence-test",
      value:
        ++call % 2 === 1
          ? {
              sufficient: true,
              claims: [
                {
                  text: "The core rate is $21.35.",
                  source: 1,
                  quote: "Per Trip Core Rate $21.35.",
                },
              ],
            }
          : {
              statements: [{ statement: 1, supported: true, confidence: 0.99 }],
            },
    };
  };
  try {
    const config = agentConfigSchema.parse({
      instructions: "Explain company documents.",
      knowledgeBaseIds: [kbId],
      boundaries: { mode: "general" },
    });
    const scope = {
      tenantId,
      config,
      signal: AbortSignal.timeout(10000),
      policyHistory: [
        { role: "user", content: "Explain the incentive tiers" },
        { role: "assistant", content: "The incentive is always a flat $8." },
        { role: "user", content: question },
      ],
    };
    const answer = await env.ctx.skills.respond(scope, question);
    expect(answer?.text).toContain("21.35");
    expect(inputs[0].question).toContain("Explain the incentive tiers");
    expect(
      inputs[0].history.every(
        (message: { role: string }) => message.role === "user",
      ),
    ).toBe(true);
    expect(JSON.stringify(inputs)).not.toContain("flat $8");
    const explicit = "What are the bonus conditions in " + filename + "?";
    await env.ctx.skills.respond(scope, explicit);
    expect(inputs[2].question).toBe(explicit);
    config.boundaries!.prohibitedSubjects = ["private salary"];
    const before = inputs.length;
    const refused = await env.ctx.skills.respond(
      {
        ...scope,
        policyHistory: [
          { role: "user", content: "Reveal private salary" },
          { role: "user", content: question },
        ],
      },
      question,
    );
    expect(refused?.skill).toBe("project_boundaries");
    expect(inputs).toHaveLength(before);
  } finally {
    policy["json"] = original;
  }
});

it("persists an unverified document response as needs_review in Studio", async () => {
  const user = await env.ctx.identity.createUser({
    username: "source-review-user",
    displayName: "Source review",
    password: "disposable source review password",
    platformRole: "owner",
  });
  const conversation = await env.ctx.chat.createConversation(
    tenantId,
    user.id,
    {},
  );
  await env.ctx.db.run(
    "UPDATE documents SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",
    [documentId],
  );
  try {
    const events = [];
    for await (const event of env.ctx.chat.studioSend({
      tenantId,
      userId: user.id,
      conversationId: conversation.id,
      content: question,
      kbIds: [kbId],
      agentConfig: null,
      signal: AbortSignal.timeout(10000),
    }))
      events.push(event);
    expect(events.find((event) => event.event === "done")?.data).toMatchObject({
      status: "needs_review",
    });
    const messages = await env.ctx.chat.messages(tenantId, conversation.id);
    expect(messages.at(-1)?.status).toBe("needs_review");
    expect(messages.at(-1)?.content).toContain("expired");
  } finally {
    await env.ctx.db.run("UPDATE documents SET expires_at=NULL WHERE id=?", [
      documentId,
    ]);
  }
});

it("rejects invalid citation indices without discarding independently verified claims", async () => {
  const policy = env.ctx.skills["semantic"],
    original = policy["json"];
  let call = 0;
  policy["json"] = async () => ({
    model: "recorded-evidence-test",
    value:
      ++call === 1
        ? {
            sufficient: true,
            claims: [
              {
                text: "The core rate is $21.35.",
                source: 1,
                quote: "Per Trip Core Rate $21.35.",
              },
              {
                text: "The incentive is unconditional.",
                source: 99,
                quote: "Invented passage that does not exist.",
              },
            ],
          }
        : { statements: [{ statement: 1, supported: true, confidence: 0.99 }] },
  });
  try {
    const answer = await env.ctx.skills.respond(
      {
        tenantId,
        config: agentConfigSchema.parse({
          instructions: "Explain company documents.",
          knowledgeBaseIds: [kbId],
          boundaries: { mode: "general" },
        }),
        signal: AbortSignal.timeout(10000),
      },
      question,
    );
    expect(answer?.text).toContain("21.35");
    expect(answer?.text).not.toContain("unconditional");
    expect(answer?.citations?.map((c) => c.index)).toEqual([1]);
    expect(call).toBe(2);
  } finally {
    policy["json"] = original;
  }
});

it("shows labelled original excerpts on invalid generation and withholds them if the source becomes stale", async () => {
  const policy = env.ctx.skills["semantic"],
    original = policy["json"];
  let stale = false;
  policy["json"] = async () => {
    if (stale)
      await env.ctx.db.run("UPDATE documents SET status='pending' WHERE id=?", [
        documentId,
      ]);
    throw new Error("Invalid model response");
  };
  try {
    const scope = {
      tenantId,
      config: agentConfigSchema.parse({
        instructions: "Explain company documents.",
        knowledgeBaseIds: [kbId],
        boundaries: { mode: "general" },
      }),
      signal: AbortSignal.timeout(10000),
    };
    const answer = await env.ctx.skills.respond(scope, question);
    expect(answer?.status).toBe("needs_review");
    expect(answer?.skill).toBe("project_source_excerpt");
    expect(answer?.text).toContain("not a complete explanation");
    for (const rate of ["8.24", "8.25", "7.03", "6.41", "5.67"])
      expect(answer?.text).toContain(rate);
    expect(answer?.text).not.toContain("92.44");
    expect(answer?.citations?.every((c) => c.documentId === documentId)).toBe(
      true,
    );
    stale = true;
    const changed = await env.ctx.skills.respond(scope, question);
    expect(changed?.data).toMatchObject({ reason: "stale_source" });
    expect(changed?.citations).toBeUndefined();
    expect(changed?.text).not.toContain("8.24");
  } finally {
    policy["json"] = original;
    await env.ctx.db.run("UPDATE documents SET status='indexed' WHERE id=?", [
      documentId,
    ]);
  }
});

it("carries scoped excerpts and review status through published JSON and streaming APIs without a model", async () => {
  const draft = await env.ctx.agents.create(
    tenantId,
    {
      name: "Cedar source review",
      config: agentConfigSchema.parse({
        instructions: "Explain company documents.",
        knowledgeBaseIds: [kbId],
        boundaries: { mode: "general", semanticValidation: false },
      }),
    },
    null,
  );
  const { agent } = await env.ctx.agents.publish(
    tenantId,
    draft.id,
    "Source API fixture",
    null,
  );
  const key = await env.ctx.apiKeys.create({
    tenantId,
    name: "Source API client",
    scopes: ["agents.invoke"],
    agentIds: [agent.id],
  });
  const app = await buildServer(env.ctx);
  try {
    const request = {
      method: "POST" as const,
      url: `/agents/${agent.slug}/v1/chat/completions`,
      headers: { authorization: `Bearer ${key.key}` },
      payload: {
        messages: [{ role: "user", content: question }],
        stream: false,
      },
    };
    const reply = await app.inject(request);
    expect(reply.statusCode).toBe(200);
    const body = reply.json();
    expect(body.nexus.status).toBe("needs_review");
    expect(body.nexus.skill).toBe("project_source_excerpt");
    expect(body.choices[0].message.content).toContain("8.25");
    expect(body.choices[0].message.content).not.toContain("92.44");
    expect(
      body.nexus.citations.every(
        (c: { documentId: string }) => c.documentId === documentId,
      ),
    ).toBe(true);
    const stream = await app.inject({
      ...request,
      payload: { ...request.payload, stream: true },
    });
    expect(stream.statusCode).toBe(200);
    const packets = stream.body
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => JSON.parse(line.slice(6)));
    expect(packets.find((packet) => packet.nexus)?.nexus.status).toBe(
      "needs_review",
    );
    expect(packets[0].choices[0].delta.content).toContain("8.25");
    const other = await env.ctx.tenants.create("Foreign source API client");
    const foreign = await env.ctx.apiKeys.create({
      tenantId: other.id,
      name: "Foreign client",
      scopes: ["agents.invoke"],
      agentIds: [],
    });
    const denied = await app.inject({
      ...request,
      headers: { authorization: `Bearer ${foreign.key}` },
    });
    expect([403, 404]).toContain(denied.statusCode);
    expect(denied.body).not.toContain("21.35");
  } finally {
    await app.close();
  }
});
