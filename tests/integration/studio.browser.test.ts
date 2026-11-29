import { chromium, type Browser, type Page } from "@playwright/test";
import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { buildServer } from "../../apps/server/src/http/server";
import { testContext } from "../helpers";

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
    "Training Center",
    "Agents",
    "Automations",
    "Evaluation",
    "AI Workspace",
  ]) {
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
