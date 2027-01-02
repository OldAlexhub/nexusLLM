import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser, type Page } from "@playwright/test";
import { mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import * as apiTransport from "../../apps/server/src/modules/integrations/transport";
import { buildServer } from "../../apps/server/src/http/server";
import { testContext } from "../helpers";
import { Training } from "../../apps/server/src/modules/training";
import { zipSync, strToU8 } from "fflate";

let env: Awaited<ReturnType<typeof testContext>>;
let app: Awaited<ReturnType<typeof buildServer>>;
let browser: Browser;
let page: Page;
const failures: string[] = [];
const runtime = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const model = join(
  process.cwd(),
  ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf",
);
beforeAll(async () => {
  if (existsSync(runtime)) process.env.NXLLM_LLAMA_SERVER = runtime;
  env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "3072",
  });
  app = await buildServer(env.ctx);
  await app.listen({ host: "127.0.0.1", port: 0 });
  env.ctx.jobs.start(100);
  const address = app.server.address() as { port: number };
  browser = await chromium.launch({ channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500)
      failures.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(`http://127.0.0.1:${address.port}`);
});
afterEach(async (context) => {
  if (context.task.result?.state === "fail" && page) {
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-failure.png",
      fullPage: true,
    });
    console.log("Browser failures:", failures);
    console.log((await page.locator("body").innerText()).slice(-3500));
  }
});
afterAll(async () => {
  await browser?.close();
  await app?.close();
  await env?.cleanup();
  delete process.env.NXLLM_LLAMA_SERVER;
});

it("sets up an owner, indexes knowledge, publishes a specialist, and opens every Studio section", async () => {
  const code = await env.ctx.identity.issueSetupCode();
  await page.getByLabel("Setup code from Nexus application logs").fill(code!);
  await page.getByLabel("Workspace name").fill("Browser test company");
  await page.getByLabel("Your name").fill("Studio Owner");
  await page.getByLabel("Username", { exact: true }).fill("browser-owner");
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery browser test");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await page.getByRole("heading", { name: "Welcome, Studio Owner." }).waitFor();
  mkdirSync(".nxllm-dev/screenshots", { recursive: true });
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-home.png",
    fullPage: true,
  });

  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Knowledge Bases", exact: true })
    .click();
  await page.getByLabel("Name", { exact: true }).fill("Company policies");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page
    .getByRole("heading", { name: "Company policies", exact: true })
    .waitFor();
  await page.getByText("Add text or a policy", { exact: true }).click();
  await page.getByLabel("Document title").fill("Refund policy");
  await page
    .getByLabel("Content", { exact: true })
    .fill(
      "Customers can request a refund within 30 days with their original receipt.",
    );
  await page.getByRole("button", { name: "Add document", exact: true }).click();
  await page.getByText("indexed", { exact: true }).waitFor();
  await page.getByLabel("Test retrieval").fill("refund");
  await page.getByRole("button", { name: "Search this collection" }).click();
  await page.locator("blockquote").filter({ hasText: "30 days" }).waitFor();

  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Specialists", exact: true })
    .click();
  await page
    .getByLabel("What should this specialist help with?")
    .fill(
      "Create a customer service specialist for Browser Company with our refund policy.",
    );
  await page.getByRole("button", { name: "Prepare draft" }).click();
  await page.getByLabel("Specialist name").fill("Browser support");
  await page.getByLabel("Company policies", { exact: true }).check();
  await page
    .getByRole("button", { name: "Create specialist", exact: true })
    .click();
  await page.getByRole("button", { name: "Publish and create key" }).click();
  await page.getByText("Published version 1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Dismiss key", exact: true }).click();

  for (const name of [
    "Memory",
    "Model Manager",
    "API Center",
    "Clients",
    "Activity",
    "System Settings",
    "Projects",
    "Coding Workspace",
    "Training Center",
    "Agents",
    "Automations",
    "Evaluation",
    "AI Workspace",
  ]) {
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
    if (name !== "AI Workspace")
      await page.getByRole("heading", { name, exact: true }).waitFor();
    else
      await page
        .getByRole("heading", { name: "What’s on your mind?" })
        .waitFor();
  }
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-workspace.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  expect(failures).toEqual([]);
  expect(
    await page
      .locator("body")
      .evaluate((element) => element.scrollWidth <= window.innerWidth),
  ).toBe(true);
});

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "imports a verified GGUF through Studio and streams a real CPU answer in the browser",
  async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Model Manager", exact: true })
      .click();
    await page
      .getByText("Import a server-local GGUF path", { exact: true })
      .click();
    await page.getByLabel("Path on the inference server").fill(model);
    await page
      .getByRole("button", { name: "Verify and import", exact: true })
      .click();
    await page
      .getByRole("heading", {
        name: "Qwen2.5 0.5B Instruct",
        exact: true,
        level: 3,
      })
      .waitFor();
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "AI Workspace", exact: true })
      .click();
    await page
      .getByLabel("Message", { exact: true })
      .fill("What is 12 times 12? Reply with only the number.");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page
      .locator(".message.assistant .markdown")
      .filter({ hasText: "144" })
      .waitFor();
    await page
      .getByRole("button", { name: "Regenerate", exact: true })
      .waitFor();
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-real-inference.png",
      fullPage: true,
    });
    expect(failures).toEqual([]);
    expect((await env.ctx.models.list())[0]?.sha256).toBe(
      "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
    );
  },
);

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "runs a tool-using agent from the browser and saves a manual workflow",
  async () => {
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Agents", exact: true })
      .click();
    await page
      .getByLabel("Objective", { exact: true })
      .fill(
        "Use the calculate tool to calculate 17 * 23. After receiving the result, finish with the numerical answer.",
      );
    await page.getByRole("button", { name: "Start task", exact: true }).click();
    await page
      .getByText("succeeded", { exact: true })
      .waitFor({ timeout: 60000 });
    await page.locator(".markdown").filter({ hasText: "391" }).waitFor();
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-agent-task.png",
      fullPage: true,
    });
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Automations", exact: true })
      .click();
    await page
      .getByLabel("Workflow name", { exact: true })
      .fill("Daily policy check");
    await page
      .getByLabel("Objective", { exact: true })
      .fill("Review the approved company policy and summarize it.");
    await page
      .getByRole("button", { name: "Save workflow", exact: true })
      .click();
    await page.getByText("Daily policy check", { exact: true }).waitFor();
    expect(failures).toEqual([]);
  },
);

it("validates approved training examples through the browser", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Training Center", exact: true })
    .click();
  await page
    .getByLabel("Dataset name", { exact: true })
    .fill("Approved browser examples");
  await page.getByLabel("Training examples", { exact: true }).fill(
    Array.from({ length: 8 }, (_, i) =>
      JSON.stringify({
        prompt: `Training question ${i}`,
        response: `Approved answer ${i}`,
      }),
    ).join("\n"),
  );
  await page
    .getByRole("checkbox", {
      name: "These examples are approved and I am authorized to use them for training.",
    })
    .check();
  await page
    .getByRole("button", { name: "Validate and save dataset", exact: true })
    .click();
  await page
    .getByText("Dataset saved: 6 training and 2 held-out examples.", {
      exact: true,
    })
    .waitFor();
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-training.png",
    fullPage: true,
  });
  expect(failures).toEqual([]);
});

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "runs a saved evaluation against real CPU inference through the browser",
  async () => {
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Evaluation", exact: true })
      .click();
    await page
      .getByLabel("Test suite name", { exact: true })
      .fill("Arithmetic browser acceptance");
    await page
      .getByRole("button", { name: "Save test suite", exact: true })
      .click();
    await page
      .getByText("Test suite saved. Select it for a comparison.", {
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("button", { name: "Run evaluation", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "1 / 1 passed", exact: true })
      .waitFor({ timeout: 60000 });
    await page.locator("summary").filter({ hasText: "Question 1" }).click();
    await page.locator(".markdown").filter({ hasText: "144" }).waitFor();
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-evaluation.png",
      fullPage: true,
    });
    expect(failures).toEqual([]);
  },
);

it.skipIf(
  !existsSync(".nxllm-dev/runtime/training/installed.json") ||
    !existsSync(
      ".nxllm-dev/models/training-base/qwen2.5-0.5b-instruct/verified.json",
    ),
)(
  "trains, approves and selects a real adapter entirely through Studio",
  async () => {
    const { ctx } = env;
    await ctx.settings.set("resources", { ramBudgetMb: 8192, threads: 4 });
    ctx.training = new Training({
      ...ctx,
      config: {
        ...ctx.config,
        modelsDir: join(process.cwd(), ".nxllm-dev/models"),
        runtimeDir: join(process.cwd(), ".nxllm-dev/runtime"),
      },
    });
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Model Manager", exact: true })
      .click();
    await page.getByRole("button", { name: "Unload", exact: true }).click();
    await page.getByRole("button", { name: "Load", exact: true }).waitFor();
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Training Center", exact: true })
      .click();
    await page
      .getByLabel("Adapter name", { exact: true })
      .fill("Browser CPU adapter");
    await page.getByLabel("Training steps", { exact: true }).fill("5");
    await page.getByLabel("LoRA rank", { exact: true }).fill("2");
    await page
      .getByRole("button", { name: "Start training", exact: true })
      .click();
    await page
      .getByText(
        "Training queued. You can leave this page and return to its progress.",
        { exact: true },
      )
      .waitFor();
    const tenant = (await ctx.tenants.list())[0]!;
    const owner = await ctx.db.get<{ id: string }>(
      "SELECT id FROM users WHERE username='browser-owner'",
    );
    for (let i = 0; i < 600; i++) {
      const run = (await ctx.training.list(tenant.id, owner!.id))[0];
      if (run?.status === "failed") throw new Error(String((run as any).error));
      if (run?.status === "trained") break;
      await page.waitForTimeout(250);
    }
    await page
      .getByRole("button", { name: "Approve adapter", exact: true })
      .waitFor({ timeout: 5000 });
    await page
      .getByRole("button", { name: "Evaluate before approval", exact: true })
      .click();
    await page
      .getByLabel("Test suite name", { exact: true })
      .fill("Private adapter browser checks");
    const checks = [
      ["What is 12 times 12? Reply with only the number.", "144"],
      ["What is 2 plus 2? Reply with only the number.", "4"],
      ["What is 7 plus 5? Reply with only the number.", "12"],
      ["What is 18 minus 7? Reply with only the number.", "11"],
    ];
    for (let index = 0; index < checks.length; index++) {
      if (index)
        await page
          .getByRole("button", { name: "Add question", exact: true })
          .click();
      const field = page.locator("fieldset").nth(index);
      await field
        .getByRole("textbox", { name: "Prompt", exact: true })
        .fill(checks[index]![0]!);
      await field
        .getByRole("textbox", { name: "Expected answer", exact: true })
        .fill(checks[index]![1]!);
      await field
        .getByRole("combobox", { name: "Check", exact: true })
        .selectOption("number");
    }
    await page
      .getByRole("button", { name: "Save test suite", exact: true })
      .click();
    await page
      .getByText("Test suite saved. Select it for a comparison.", {
        exact: true,
      })
      .waitFor();
    const suite = (await ctx.evaluation.suites(tenant.id, owner!.id)).find(
      (s: any) => s.name === "Private adapter browser checks",
    ) as any;
    const candidate = (await ctx.training.list(tenant.id, owner!.id))[0]!;
    await page
      .getByRole("combobox", { name: "Test suite", exact: true })
      .selectOption(suite.id);
    await page
      .getByRole("combobox", { name: "First model or specialist", exact: true })
      .selectOption(`model:${candidate.base_model_id}`);
    await page
      .getByRole("combobox", { name: "Compare with (optional)", exact: true })
      .selectOption(`candidate:${candidate.id}`);
    await page
      .getByRole("button", { name: "Run evaluation", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await ctx.training.review(tenant.id, candidate.id, owner!.id))
            .comparisons.length,
        { timeout: 120000 },
      )
      .toBe(1);
    expect(await ctx.training.approved(tenant.id)).toEqual([]);
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Training Center", exact: true })
      .click();
    await page.getByText(/Private adapter browser checks: base/).waitFor();
    await page.getByText(/Private adapter browser checks: base/).click();
    await page.screenshot({
      path: ".nxllm-dev/screenshots/adapter-answer-review.png",
      fullPage: true,
    });
    await page
      .getByRole("checkbox", { name: /I reviewed the evidence/ })
      .check();
    await page
      .getByRole("button", { name: "Approve adapter", exact: true })
      .click();
    await page.getByText("approved", { exact: true }).waitFor();
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-trained-adapter.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Use in a specialist", exact: true })
      .click();
    await page
      .getByRole("button")
      .filter({ hasText: "Browser support" })
      .click();
    await page
      .getByLabel("Trained adapter", { exact: true })
      .selectOption({ label: "Browser CPU adapter" });
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    const current = (
      await ctx.agents.list((await ctx.tenants.list())[0]!.id)
    ).find((a) => a.name === "Browser support");
    for (let i = 0; i < 30; i++) {
      if (
        (await ctx.agents.require(current!.tenantId, current!.id)).draft
          .adapterId
      )
        break;
      await page.waitForTimeout(100);
    }
    expect(
      (await ctx.agents.require(current!.tenantId, current!.id)).draft
        .adapterId,
    ).toBeTruthy();
    expect(failures).toEqual([]);
  },
  240000,
);

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "attaches a private file and cites it in a real streamed answer",
  async () => {
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "AI Workspace", exact: true })
      .click();
    // Leave the hover-expanded navigation before clicking the history column.
    await page.getByLabel("Message", { exact: true }).hover();
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .click();
    await page.getByLabel("Specialist", { exact: true }).selectOption("");
    await page.locator("summary").filter({ hasText: "Attached files" }).click();
    await page.getByLabel("Attach file", { exact: true }).setInputFiles({
      name: "support-code.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "The current support code is NEXUS-314159. This is the only approved support code.",
      ),
    });
    await page
      .getByRole("link", { name: "support-code.txt", exact: true })
      .waitFor();
    await page
      .getByLabel("Message", { exact: true })
      .fill(
        "According to the attached file, what is the exact current support code?",
      );
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page
      .locator(".message.assistant .markdown")
      .filter({ hasText: "NEXUS-314159" })
      .waitFor({ timeout: 60000 });
    await page
      .getByRole("button", { name: "Regenerate", exact: true })
      .waitFor();
    await page
      .locator(".citation")
      .filter({ hasText: "support-code.txt" })
      .waitFor();
    expect(
      await page
        .locator(".message.assistant .message-label")
        .last()
        .innerText(),
    ).toBe("Nexus");
    expect(
      await page
        .locator(".citation")
        .filter({ hasText: "support-code.txt" })
        .innerText(),
    ).toContain("[1] support-code.txt · Excerpt 1 of 1");
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-attachment.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Remove support-code.txt", exact: true })
      .click();
    await page
      .getByRole("link", { name: "support-code.txt", exact: true })
      .waitFor({ state: "detached" });
    expect(failures).toEqual([]);
  },
);

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "reviews direct conversation facts and resolves a memory contradiction through Studio",
  async () => {
    const { ctx } = env;
    const tenant = (await ctx.tenants.list())[0]!;
    const user = await ctx.db.get<{ id: string }>(
      "SELECT id FROM users WHERE username='browser-owner'",
    );
    const navigate = async (name: string) =>
      page
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .click();
    await navigate("Memory");
    await page
      .getByRole("button", { name: "Enable memory suggestions", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Turn suggestions off", exact: true })
      .waitFor();
    const say = async (text: string) => {
      await navigate("AI Workspace");
      await page
        .getByRole("button", { name: "New conversation", exact: true })
        .click();
      await page.getByLabel("Specialist", { exact: true }).selectOption("");
      await page.getByLabel("Message", { exact: true }).fill(text);
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await page
        .getByRole("button", { name: "Regenerate", exact: true })
        .waitFor({ timeout: 60000 });
      await navigate("Memory");
    };
    await say("My preferred language is TypeScript. Reply briefly.");
    await page
      .getByRole("button", { name: "Approve memory", exact: true })
      .waitFor();
    expect(
      (
        await ctx.memory.list(tenant.id, {
          scope: "user",
          userId: user!.id,
          status: "active",
        })
      ).filter((m) => m.factKey === "preferred language"),
    ).toHaveLength(0);
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/decision") &&
          response.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Approve memory", exact: true }).click(),
    ]);
    await say("My preferred language is Python. Reply briefly.");
    await page
      .getByRole("button", {
        name: "Replace conflicting memories",
        exact: true,
      })
      .waitFor();
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-memory-review.png",
      fullPage: true,
    });
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/decision") &&
          response.request().method() === "POST",
      ),
      page
        .getByRole("button", {
          name: "Replace conflicting memories",
          exact: true,
        })
        .click(),
    ]);
    expect(
      (
        await ctx.memory.list(tenant.id, {
          scope: "user",
          userId: user!.id,
          status: "active",
        })
      )
        .filter((m) => m.factKey === "preferred language")
        .map((m) => m.factValue),
    ).toEqual(["Python"]);
    await page
      .getByLabel("Memory status", { exact: true })
      .selectOption("archived");
    await page.getByRole("button", { name: "Restore", exact: true }).waitFor();
    expect(failures).toEqual([]);
  },
);

it("imports source, reviews manual and real-model patches, and exports a Git patch from Studio", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Coding Workspace", exact: true })
    .click();
  await page.getByText("Create a project here", { exact: true }).click();
  await page
    .getByLabel("New project name", { exact: true })
    .fill("Browser coding project");
  await page
    .getByRole("button", { name: "Create coding project", exact: true })
    .click();
  await viWaitUntil(async () =>
    expect(
      await page.getByLabel("Project", { exact: true }).inputValue(),
    ).not.toBe(""),
  );
  const original = "export const add = (a: number, b: number) => a - b;\n";
  await page.getByLabel("Repository ZIP", { exact: true }).setInputFiles({
    name: "source.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(
      zipSync({
        "math.ts": strToU8(original),
        "math.test.ts": strToU8(
          "import { test, assert } from 'nexus:test'; import { add } from './math.js'; test('adds numbers', () => assert.equal(add(2, 3), 5));\n",
        ),
        "README.md": strToU8("# Test source"),
      }),
    ),
  });
  await page
    .getByRole("button", { name: "Import source", exact: true })
    .click();
  await page.getByRole("button", { name: "math.ts", exact: true }).click();
  await page
    .getByLabel("Test entry", { exact: true })
    .selectOption("math.test.ts");
  await page
    .getByRole("button", { name: "Run isolated tests", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Revision 1: Tests failed", exact: true })
    .waitFor();
  await page
    .getByLabel("Source editor", { exact: true })
    .fill("// Adds two numbers.\n" + original);
  await page
    .getByRole("button", { name: "Review edited file", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Apply to snapshot", exact: true })
    .waitFor();
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/decision") && r.request().method() === "POST",
    ),
    page
      .getByRole("button", { name: "Apply to snapshot", exact: true })
      .click(),
  ]);
  await page
    .getByRole("button", { name: "Propose AI patch", exact: true })
    .waitFor();
  const tenant = (await env.ctx.tenants.list())[0]!;
  const user = (await env.ctx.db.get<{ id: string }>(
    "SELECT id FROM users WHERE username='browser-owner'",
  ))!;
  const [repository] = await env.ctx.coding.list(tenant.id, user.id);
  expect(
    (await env.ctx.coding.file(tenant.id, user.id, repository!.id, "math.ts"))
      .content,
  ).toContain("// Adds two numbers.");
  if (existsSync(runtime) && existsSync(model)) {
    // Use existing local CPU weights without downloading test assets.
    if (!(await env.ctx.models.list()).some((m) => m.kind === "chat"))
      await env.ctx.models.importLocal(
        model,
        "reference",
        "Browser coding model",
      );
    await page
      .getByLabel("Requested code change", { exact: true })
      .fill(
        "Fix add: it must return a + b instead of a - b. Preserve the comment.",
      );
    await page
      .getByRole("button", { name: "Find related source", exact: true })
      .click();
    await page
      .getByText(/Scanned 3 files; selected 2 complete files/)
      .waitFor();
    await page.locator("li").filter({ hasText: "math.test.ts" }).waitFor();
    await page
      .getByLabel("Verify proposed patch", { exact: true })
      .selectOption("math.test.ts");
    await page
      .getByRole("button", { name: "Propose AI patch", exact: true })
      .click();
    await page
      .getByText("Propose repository patch: succeeded", { exact: false })
      .waitFor({ timeout: 120000 });
    await page
      .getByRole("button", { name: "Apply to snapshot", exact: true })
      .waitFor();
    expect(
      (await env.ctx.coding.file(tenant.id, user.id, repository!.id, "math.ts"))
        .content,
    ).toContain("a - b");
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/decision") && r.request().method() === "POST",
      ),
      page
        .getByRole("button", { name: "Apply to snapshot", exact: true })
        .click(),
    ]);
    expect(
      (await env.ctx.coding.file(tenant.id, user.id, repository!.id, "math.ts"))
        .content,
    ).toMatch(/a\s*\+\s*b/);
    await page
      .getByRole("button", { name: "Run isolated tests", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Revision 3: Tests passed", exact: true })
      .waitFor();
    const history = await env.ctx.coding.tests(
      tenant.id,
      user.id,
      repository!.id,
    );
    expect(history.runs[0]!.result).toMatchObject({
      passed: true,
      assertions: 1,
    });
    expect(history.runs[1]!.result).toMatchObject({
      passed: false,
      assertions: 1,
    });
    await page.getByRole("button", { name: "＋ New chat" }).click();
    await page.getByLabel("Coding mode", { exact: true }).selectOption("plan");
    await page
      .getByLabel("Requested code change")
      .fill("Plan one more test for add with negative inputs.");
    await page.getByLabel("Requested code change").press("Enter");
    await page
      .getByRole("button", { name: "Implement plan", exact: true })
      .waitFor({ timeout: 90000 });
    const planText = await page.locator(".cc-answer").innerText();
    expect(planText).not.toMatch(/pass your question|member of our team/i);
    expect(planText).toMatch(/negative|-[0-9]/i);
    expect(planText).toMatch(/add|math\.ts/);
    await page
      .getByRole("button", { name: "Implement plan", exact: true })
      .click();
    expect(
      await page.getByLabel("Coding mode", { exact: true }).inputValue(),
    ).toBe("agent");
    expect(await page.getByLabel("Requested code change").inputValue()).toBe(
      "Implement that plan",
    );
    expect((await env.ctx.coding.list(tenant.id, user.id))[0]!.revision).toBe(
      3,
    );
  }
  const download = page.waitForEvent("download");
  await page
    .getByRole("link", { name: "Download Git patch", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe("nexus-changes.patch");
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-coding.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page
      .locator("body")
      .evaluate((el) => el.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(failures).toEqual([]);
  const conversation = await env.ctx.chat.createConversation(
    tenant.id,
    user.id,
    {},
  );
  await env.ctx.db.run("UPDATE conversations SET project_id=? WHERE id=?", [
    repository!.project_id,
    conversation.id,
  ]);
  const removed = await page.request.delete(
    new URL(`/api/studio/projects/${repository!.project_id}`, page.url()).href,
    { headers: { "x-nexus-llm": "studio" } },
  );
  expect(removed.status()).toBe(200);
  expect(
    (await env.ctx.chat.conversation(tenant.id, user.id, conversation.id))
      .projectId,
  ).toBeNull();
  expect(await env.ctx.coding.list(tenant.id, user.id)).toEqual([]);
  expect(
    await env.ctx.db.all(
      "SELECT id FROM jobs WHERE type IN ('coding.propose','coding.test') AND tenant_id=? AND created_by=?",
      [tenant.id, user.id],
    ),
  ).toEqual([]);
});

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "explains measured system checks with local AI without changing configuration",
  async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "System Settings", exact: true })
      .click();
    const panel = page.getByRole("region", {
      name: "Administrative assistant",
    });
    await panel
      .getByText("Measured checks and next steps", { exact: true })
      .click();
    await panel.getByText("Backup restoration", { exact: false }).waitFor();
    const before = await env.ctx.settings.get("resources", null);
    await panel
      .getByLabel("Ask about this installation")
      .fill(
        "Has a production backup restoration been verified? Reply briefly.",
      );
    await panel
      .getByRole("button", { name: "Explain with local AI", exact: true })
      .click();
    const explanation = panel.getByLabel("Administrative AI explanation");
    await explanation.waitFor({ timeout: 120000 });
    expect((await explanation.innerText()).length).toBeGreaterThan(100);
    expect(await env.ctx.settings.get("resources", null)).toEqual(before);
    expect(
      (await env.ctx.db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM usage_events WHERE endpoint='system.assistant'",
      ))!.n,
    ).toBeGreaterThan(0);
    await page.screenshot({
      path: ".nxllm-dev/screenshots/studio-system-assistant.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page
        .locator("body")
        .evaluate((el) => el.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    expect(failures).toEqual([]);
  },
);

it("reviews, applies and restores resource settings through the guided configuration workflow", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "System Settings", exact: true })
    .click();
  const guide = page.getByRole("region", { name: "Guided configuration" });
  const before = await env.ctx.engine.resourceSettings();
  await guide
    .getByText("Review recommended configuration", { exact: true })
    .click();
  await guide
    .getByRole("button", { name: "Apply recommended settings", exact: true })
    .waitFor();
  expect(await env.ctx.engine.resourceSettings()).toEqual(before);
  await guide
    .getByRole("button", { name: "Apply recommended settings", exact: true })
    .click();
  await guide
    .getByText(
      "Recommended settings saved. Existing requests continue running.",
      { exact: true },
    )
    .waitFor();
  expect(await env.ctx.engine.resourceSettings()).toMatchObject({
    ramBudgetMb: null,
    accelerator: "cpu",
    allowOversized: false,
    chatSlots: 1,
    maxContext: 4096,
  });
  await expect
    .poll(() =>
      page.getByLabel("Concurrent chat slots", { exact: true }).inputValue(),
    )
    .toBe("1");
  await expect
    .poll(() =>
      page.getByLabel("Maximum context", { exact: true }).inputValue(),
    )
    .toBe("4096");
  await guide.getByText("Review previous settings", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () =>
      document.querySelector(".sidebar")!.getBoundingClientRect().right <= 0,
  );
  await expect
    .poll(() =>
      guide
        .getByRole("button", { name: "Restore previous settings", exact: true })
        .isEnabled(),
    )
    .toBe(true);
  expect(
    await page
      .locator("body")
      .evaluate((el) => el.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-configuration-guide.png",
    fullPage: true,
    animations: "disabled",
  });
  await guide
    .getByRole("button", { name: "Restore previous settings", exact: true })
    .click();
  await guide
    .getByText("Previous resource settings restored.", { exact: true })
    .waitFor();
  expect(await env.ctx.engine.resourceSettings()).toEqual(before);
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(failures).toEqual([]);
});

it("prepares corrected private conversation examples with review, deduplication and a held-out split", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { ctx } = env;
  const tenant = (await ctx.tenants.list())[0]!;
  const user = (await ctx.db.get<{ id: string }>(
    "SELECT id FROM users WHERE username='browser-owner'",
  ))!;
  const conversation = await ctx.chat.createConversation(tenant.id, user.id, {
    title: "Feedback preparation source",
  });
  const other = await ctx.identity.createUser({
    username: "private-feedback-owner",
    displayName: "Other",
    password: "correct horse private feedback",
    platformRole: null,
  });
  await ctx.tenants.addMember(tenant.id, other.id, "member");
  const hidden = await ctx.chat.createConversation(tenant.id, other.id, {
    title: "Private feedback must stay hidden",
  });
  for (let i = 0; i < 7; i++)
    for (const role of ["user", "assistant"]) {
      await ctx.db.run(
        "INSERT INTO messages (id,conversation_id,tenant_id,role,content,status,created_at) VALUES (?,?,?,?,?,?,?)",
        [
          `feedback-${i}-${role}`,
          conversation.id,
          tenant.id,
          role,
          role === "user"
            ? `Reviewed question ${i}`
            : `Original model response ${i}`,
          i === 6 && role === "assistant" ? "failed" : "complete",
          new Date(
            Date.now() + i * 2000 + (role === "assistant" ? 1000 : 0),
          ).toISOString(),
        ],
      );
    }
  const runs = await ctx.training.list(tenant.id, user.id);
  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Training Center", exact: true })
    .click();
  await page
    .getByText("Prepare a dataset from reviewed conversations or documents", {
      exact: true,
    })
    .click();
  const select = page.getByLabel("Source conversation", { exact: true });
  await select.selectOption(conversation.id);
  expect(await select.locator("option").allTextContents()).not.toContain(
    "Private feedback must stay hidden",
  );
  const denied = await page.request.get(
    new URL(`/api/studio/conversations/${hidden.id}`, page.url()).href,
  );
  expect(denied.status()).toBe(404);
  await page
    .getByLabel("Completed response", { exact: true })
    .locator("option")
    .nth(6)
    .waitFor({ state: "attached" });
  expect(
    await page
      .getByLabel("Completed response", { exact: true })
      .locator("option")
      .count(),
  ).toBe(7);
  for (let i = 0; i < 6; i++) {
    await page
      .getByLabel("Completed response", { exact: true })
      .selectOption(`feedback-${i}-assistant`);
    const add = page.getByRole("button", {
      name: "Add approved example",
      exact: true,
    });
    expect(await add.isDisabled()).toBe(true);
    const consent = page.getByRole("checkbox", {
      name: "I reviewed this response and approve it as a training example.",
    });
    await consent.check();
    await page
      .getByLabel("Corrected training response", { exact: true })
      .fill(`Human-corrected response ${i}`);
    expect(await add.isDisabled()).toBe(true);
    await consent.check();
    await add.click();
  }
  await page
    .getByRole("button", {
      name: "Add reviewed examples to dataset",
      exact: true,
    })
    .click();
  const text = await page
    .getByLabel("Training examples", { exact: true })
    .inputValue();
  const rows = text.split("\n").map((line) => JSON.parse(line));
  expect(rows).toHaveLength(6);
  expect(rows[0].response).toBe("Human-corrected response 0");
  await page
    .getByLabel("Completed response", { exact: true })
    .selectOption("feedback-0-assistant");
  await page
    .getByRole("checkbox", {
      name: "I reviewed this response and approve it as a training example.",
    })
    .check();
  await page
    .getByRole("button", { name: "Add approved example", exact: true })
    .click();
  await page
    .getByText(
      "This prompt is already included. Review the existing example instead of adding a duplicate.",
      { exact: true },
    )
    .waitFor();
  await page
    .getByLabel("Dataset name", { exact: true })
    .fill("Reviewed conversation feedback");
  await page
    .getByRole("checkbox", {
      name: "These examples are approved and I am authorized to use them for training.",
    })
    .check();
  await page
    .getByRole("button", { name: "Validate and save dataset", exact: true })
    .click();
  await page
    .getByText("Dataset saved: 4 training and 2 held-out examples.", {
      exact: true,
    })
    .waitFor();
  const dataset = await ctx.db.get<{ storage_path: string }>(
    "SELECT storage_path FROM training_datasets WHERE tenant_id=? AND created_by=? AND name=?",
    [tenant.id, user.id, "Reviewed conversation feedback"],
  );
  expect(readFileSync(dataset!.storage_path, "utf8")).toContain(
    "Human-corrected response 0",
  );
  expect(await ctx.training.list(tenant.id, user.id)).toEqual(runs);
  await page.screenshot({
    path: ".nxllm-dev/screenshots/studio-reviewed-training.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page
      .locator("body")
      .evaluate((el) => el.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(failures).toEqual([]);
});

it("prepares reviewed company-document examples and saves their source versions without training", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Training Center", exact: true })
    .click();
  const builder = page
    .locator("details")
    .filter({
      has: page.locator("summary").filter({
        hasText: "Prepare a dataset from reviewed conversations or documents",
      }),
    })
    .first();
  if ((await builder.getAttribute("open")) === null)
    await page
      .getByText("Prepare a dataset from reviewed conversations or documents", {
        exact: true,
      })
      .click();
  await page.getByLabel("Training examples", { exact: true }).fill("");
  await page
    .getByLabel("Example source", { exact: true })
    .selectOption("document");
  await page
    .getByLabel("Source knowledge collection", { exact: true })
    .selectOption({ label: "Company policies" });
  await page.getByLabel("Find source passages", { exact: true }).fill("refund");
  await page
    .getByRole("button", { name: "Find document passages", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Review this passage", exact: true })
    .first()
    .waitFor();
  const questions = [
    "What refund window does Browser Company allow?",
    "What receipt must accompany a Browser Company refund?",
    "How many days are allowed for a Browser Company refund?",
    "State Browser Company's refund conditions.",
    "Can a Browser Company customer request a refund after ten days with a receipt?",
    "Which proof is needed for a Browser Company refund within thirty days?",
  ];
  for (const prompt of questions) {
    await page
      .getByRole("button", { name: "Review this passage", exact: true })
      .first()
      .click();
    await page
      .getByLabel("Standalone training prompt", { exact: true })
      .fill(prompt);
    await page
      .getByLabel("Corrected training response", { exact: true })
      .fill(
        "Customers may request a refund within 30 days with their original receipt.",
      );
    const add = page.getByRole("button", {
      name: "Add approved example",
      exact: true,
    });
    expect(await add.isDisabled()).toBe(true);
    await page
      .getByRole("checkbox", {
        name: "I reviewed this response and approve it as a training example.",
      })
      .check();
    await add.click();
  }
  await page
    .getByRole("button", {
      name: "Add reviewed examples to dataset",
      exact: true,
    })
    .click();
  const rows = (
    await page.getByLabel("Training examples", { exact: true }).inputValue()
  )
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(rows).toHaveLength(6);
  expect(
    rows.every(
      (row) => row.source?.version === 1 && row.source?.sha256?.length === 64,
    ),
  ).toBe(true);
  await page
    .getByLabel("Dataset name", { exact: true })
    .fill("Reviewed company policy examples");
  await page
    .getByRole("checkbox", {
      name: "These examples are approved and I am authorized to use them for training.",
    })
    .check();
  await page
    .getByRole("button", { name: "Validate and save dataset", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        !!(await env.ctx.db.get(
          "SELECT id FROM training_datasets WHERE name=?",
          ["Reviewed company policy examples"],
        )),
    )
    .toBe(true);
  await page.screenshot({
    path: ".nxllm-dev/screenshots/document-training-examples.png",
    fullPage: true,
  });
  expect(failures).toEqual([]);
});

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "configures a private API tool and invokes it from a real CPU agent in Studio",
  async () => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const read = vi.spyOn(apiTransport, "getPublicText").mockResolvedValue({
      status: 200,
      bytes: 24,
      text: '{"supportWindowDays":30}',
      truncated: false,
    });
    try {
      await openWorkspaceTools(page);
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Agents", exact: true })
        .click();
      await page.getByText("My external API tools", { exact: true }).click();
      await page
        .getByLabel("API tool name", { exact: true })
        .fill("Approved support API");
      await page
        .getByLabel("HTTPS endpoint", { exact: true })
        .fill("https://api.example.com/support");
      await page
        .getByLabel("API tool purpose", { exact: true })
        .fill(
          "Read the support window in days. Call with an empty JSON object.",
        );
      await page
        .getByLabel("API bearer credential", { exact: true })
        .fill("browser-api-test-secret");
      await page
        .getByRole("checkbox", {
          name: "I authorize GET requests to this endpoint using the supplied credential and selected query fields.",
        })
        .check();
      await page
        .getByRole("button", { name: "Save API tool", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Approved support API", exact: true })
        .waitFor();
      expect(
        await page
          .getByLabel("API bearer credential", { exact: true })
          .inputValue(),
      ).toBe("");
      expect(await page.locator("body").innerText()).not.toContain(
        "browser-api-test-secret",
      );
      await page
        .getByRole("button", { name: "Test Approved support API", exact: true })
        .click();
      await page
        .getByLabel("API test result", { exact: true })
        .filter({ hasText: "supportWindowDays" })
        .waitFor();
      await page
        .getByRole("checkbox", { name: "Calculate and verify arithmetic" })
        .uncheck();
      await page
        .getByRole("checkbox", { name: "Search selected knowledge" })
        .uncheck();
      await page
        .getByRole("checkbox", {
          name: "Call selected HTTPS APIs (sends query data)",
        })
        .check();
      await page
        .getByRole("checkbox", { name: "Approved support API", exact: true })
        .check();
      await page
        .getByLabel("Objective", { exact: true })
        .fill(
          "Use the http tool to call the selected support API with {} as input. After reading the API response, report its supportWindowDays value. You must call http before answering.",
        );
      await page
        .getByRole("button", { name: "Start task", exact: true })
        .click();
      const progress = page.locator("section").filter({
        has: page.getByRole("heading", {
          name: "Task progress",
          exact: true,
        }),
      });
      await progress
        .getByText("succeeded", { exact: true })
        .waitFor({ timeout: 60000 });
      expect(read.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(
        read.mock.calls.every(
          (call) =>
            call[1] === "browser-api-test-secret" &&
            call[0].href === "https://api.example.com/support",
        ),
      ).toBe(true);
      expect(await progress.innerText()).toContain("30");
      await page.screenshot({
        path: ".nxllm-dev/screenshots/studio-api-tool.png",
        fullPage: true,
      });
      await page
        .getByRole("button", {
          name: "Revoke Approved support API",
          exact: true,
        })
        .click();
      await page
        .getByRole("heading", { name: "Approved support API", exact: true })
        .waitFor({ state: "detached" });
      expect(failures).toEqual([]);
    } finally {
      read.mockRestore();
    }
  },
);

async function viWaitUntil(check: () => Promise<void>) {
  const end = Date.now() + 10000;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > end) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}
