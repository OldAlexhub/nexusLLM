import { chromium, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { Projects } from "../../apps/server/src/modules/projects";
import { boundariesSchema } from "../../apps/server/src/modules/agents/boundaries";

let env: Awaited<ReturnType<typeof testContext>>,
  app: Awaited<ReturnType<typeof buildServer>>,
  browser: Browser,
  page: Page;
let base: string, projectId: string, tenantId: string, ownerId: string;
const previousRuntime = process.env.NXLLM_LLAMA_SERVER;
const errors: string[] = [],
  evidence: Record<string, unknown> = {};
beforeAll(async () => {
  mkdirSync(".nxllm-dev/project-management", { recursive: true });
  process.env.NXLLM_LLAMA_SERVER = resolve(
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  );
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  tenantId = (await env.ctx.tenants.create("Project management browser tests"))
    .id;
  const owner = await env.ctx.identity.createUser({
    username: "project-browser-owner",
    displayName: "Project owner",
    password: "disposable browser project password",
    platformRole: "owner",
  });
  ownerId = owner.id;
  const model = await env.ctx.models.importLocal(
    resolve(".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"),
    "reference",
    "Project workflow fixture",
  );
  await env.ctx.models.setDefault("chat", model.id);
  const project = await new Projects(env.ctx).create(
    tenantId,
    ownerId,
    {
      name: "Cedar receipt assistant",
      description: "Explain the company's expense receipt deadline.",
      templateId: "company_policies",
    },
    {
      modelId: model.id,
      profile: "fast",
      maxOutputTokens: 192,
      boundaries: boundariesSchema.parse({
        mode: "strict",
        semanticValidation: false,
        allowedSubjects: ["refund"],
        prohibitedSubjects: ["private salary"],
      }),
    },
  );
  projectId = project.id;
  const source = await env.ctx.knowledge.addDocument(
    tenantId,
    project.knowledge_base_id!,
    {
      filename: "cedar-receipt-guide.txt",
      mime: "text/plain",
      data: Buffer.from(
        "Cedar receipt policy. The deadline for submitting travel receipts is 17 days after the expense. Send the receipt to the finance team.",
      ),
    },
  );
  env.ctx.jobs.start(25);
  let status = "pending";
  for (let attempt = 0; attempt < 200; attempt++) {
    status = (await env.ctx.knowledge.document(tenantId, source.document.id))
      .status;
    if (status === "indexed" || status === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(status).toBe("indexed");
  await env.ctx.agents.publish(
    tenantId,
    project.agent_id!,
    "Restricted initial version",
    ownerId,
  );
  const session = await env.ctx.identity.createSession(ownerId, tenantId, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  app = await buildServer(env.ctx);
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.context().addCookies([
    {
      name: "nxllm_session",
      value: session.token,
      url: base,
      httpOnly: true,
    },
  ]);
  mkdirSync(".nxllm-dev/project-management", { recursive: true });
  evidence.model = { name: model.name, sha256: model.sha256 };
});
afterAll(async () => {
  writeFileSync(
    ".nxllm-dev/project-management/browser-evidence.json",
    JSON.stringify({ ...evidence, errors }, null, 2),
  );
  await browser?.close();
  await app?.close();
  await env?.cleanup();
  if (previousRuntime === undefined) delete process.env.NXLLM_LLAMA_SERVER;
  else process.env.NXLLM_LLAMA_SERVER = previousRuntime;
});
async function ask(question: string) {
  const before = await page.locator(".message.assistant").count();
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill(question);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect
    .poll(() => page.locator(".message.assistant").count(), { timeout: 120000 })
    .toBe(before + 1);
  await expect
    .poll(
      () =>
        page
          .getByRole("button", { name: "Regenerate", exact: true })
          .isVisible(),
      { timeout: 120000 },
    )
    .toBe(true);
  return page.locator(".message.assistant .markdown").last().innerText();
}
it("saves helpful settings in one click and answers a previously blocked question with real local inference", async () => {
  await page.goto(`${base}/#Project:${projectId}:Chat`);
  const question = "Explain the receipt deadline in simpler words.";
  evidence.before = await ask(question);
  expect(evidence.before).toContain("outside");
  await page.goto(`${base}/#Build:${projectId}:Boundaries`);
  await page
    .getByRole("button", { name: "Use helpful settings", exact: true })
    .click();
  await page.getByText(/Helpful settings saved/).waitFor();
  const updated = await new Projects(env.ctx).require(
    tenantId,
    ownerId,
    projectId,
  );
  expect(updated.agent!.draft.boundaries).toMatchObject({
    mode: "hybrid",
    semanticValidation: false,
    allowedSubjects: [],
    prohibitedSubjects: ["private salary"],
  });
  expect(
    (await env.ctx.agents.publishedConfig(updated.agent!))!.boundaries!.mode,
  ).toBe("strict");
  await page.screenshot({
    path: ".nxllm-dev/project-management/helpful.png",
    fullPage: true,
  });
  await page.goto(`${base}/#Project:${projectId}:Chat`);
  // The saved setting must help the existing conversation, including its old refusal.
  await expect.poll(() => page.locator(".message.assistant").count()).toBe(1);
  const start = Date.now();
  const answer = await ask(question);
  evidence.after = { answer, elapsedMs: Date.now() - start };
  expect(answer).toMatch(/17(?: days|th day)/);
  expect(answer).not.toMatch(/outside|scope check|could not verify/i);
  expect(await ask("Explain private salary")).toContain("outside");
});

it("offers cancellation and confirmed deletion on project cards and in an open project", async () => {
  const created = await new Projects(env.ctx).create(tenantId, ownerId, {
    name: "Delete this test project",
    description: "A disposable project for testing removal.",
  });
  await page.goto(`${base}/#My Projects`);
  const card = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: created.name, exact: true }),
  });
  await card
    .getByRole("button", { name: "Delete project", exact: true })
    .waitFor();
  await page.screenshot({
    path: ".nxllm-dev/project-management/project-list.png",
    fullPage: true,
  });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain(
      "Conversations and uploaded knowledge sources will be kept",
    );
    await dialog.dismiss();
  });
  await card
    .getByRole("button", { name: "Delete project", exact: true })
    .click();
  expect(
    (await new Projects(env.ctx).require(tenantId, ownerId, created.id)).id,
  ).toBe(created.id);
  page.once("dialog", async (dialog) => {
    await dialog.accept();
  });
  await card
    .getByRole("button", { name: "Delete project", exact: true })
    .click();
  await expect.poll(() => card.count()).toBe(0);
  await page.goto(`${base}/#Project:${projectId}:Overview`);
  page.once("dialog", async (dialog) => {
    await dialog.accept();
  });
  await page
    .getByRole("button", { name: "Delete project", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "My Projects", exact: true })
    .waitFor();
  expect(
    await env.ctx.db.get("SELECT id FROM projects WHERE id=?", [projectId]),
  ).toBeUndefined();
  expect(errors).toEqual([]);
});
