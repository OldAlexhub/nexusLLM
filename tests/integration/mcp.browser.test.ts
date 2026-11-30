import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../helpers";
import { mcpFixture } from "../mcp-fixture";
import { buildServer } from "../../apps/server/src/http/server";

const runtime = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const model = join(
  process.cwd(),
  ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf",
);
let browser: Browser | undefined, page: Page | undefined;
const cleanup: (() => Promise<void>)[] = [];
afterEach(async (context) => {
  if (context.task.result?.state === "fail" && page) {
    console.log((await page.locator("body").innerText()).slice(-4500));
    await page.screenshot({
      path: ".nxllm-dev/screenshots/mcp-failure.png",
      fullPage: true,
    });
  }
  await browser?.close();
  browser = undefined;
  page = undefined;
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
});

it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "discovers and approves MCP tools in Studio and uses a real CPU agent over real MCP/TLS",
  async () => {
    vi.stubEnv("NXLLM_LLAMA_SERVER", runtime);
    const env = await testContext({
      NXLLM_LLAMA_SERVER: runtime,
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "3072",
    });
    cleanup.push(env.cleanup);
    const remote = await mcpFixture(env.dir);
    cleanup.push(remote.close);
    const { ctx } = env;
    const tenant = await ctx.tenants.create("MCP browser");
    const user = await ctx.identity.createUser({
      username: "mcp-browser",
      displayName: "MCP Browser",
      password: "correct horse MCP browser",
      platformRole: "owner",
    });
    await ctx.models.importLocal(model, "reference", "MCP CPU model");
    const session = await ctx.identity.createSession(user.id, tenant.id, {
      mfa: false,
      ip: null,
      userAgent: null,
    });
    const app = await buildServer(ctx);
    cleanup.push(() => app.close());
    await app.listen({ host: "127.0.0.1", port: 0 });
    ctx.jobs.start(100);
    const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
    browser = await chromium.launch({ channel: "msedge", headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    mkdirSync(".nxllm-dev/screenshots", { recursive: true });
    await page.context().addCookies([
      {
        name: "nxllm_session",
        value: session.token,
        url: base,
        httpOnly: true,
      },
    ]);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base);
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Agents", exact: true })
      .click();
    await page.getByText("My MCP tools", { exact: true }).click();
    await page
      .getByLabel("MCP server name", { exact: true })
      .fill("Support MCP");
    await page
      .getByLabel("MCP HTTPS endpoint", { exact: true })
      .fill(remote.url);
    await page
      .getByLabel("MCP bearer credential, optional", { exact: true })
      .fill("fixture-secret-token");
    await page
      .getByRole("checkbox", {
        name: "I authorize connecting to this server to discover its tools.",
      })
      .check();
    await page
      .getByRole("button", { name: "Discover MCP tools", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Support MCP", exact: true })
      .waitFor();
    expect(
      await page.getByLabel("MCP bearer credential, optional").inputValue(),
    ).toBe("");
    expect(
      await page.getByLabel("Select MCP delete_records").isDisabled(),
    ).toBe(true);
    expect(remote.state.calls).toBe(0);
    await page.getByLabel("Select MCP support_window", { exact: true }).check();
    expect(
      await page
        .getByRole("button", {
          name: "Approve selected read tools",
          exact: true,
        })
        .isDisabled(),
    ).toBe(true);
    await page
      .getByRole("checkbox", {
        name: "I trust this server and authorize the selected tools to read data using this credential. I have checked that these tools do not make changes.",
      })
      .check();
    await page
      .getByRole("button", { name: "Approve selected read tools", exact: true })
      .click();
    await page.getByText("1 approved tools", { exact: false }).waitFor();
    await page.getByText("Test support_window", { exact: true }).click();
    await page
      .getByRole("button", { name: "Run approved support_window", exact: true })
      .click();
    await page
      .getByLabel("MCP test result")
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
        name: "Use selected MCP read tools (sends arguments)",
      })
      .check();
    await page
      .getByRole("checkbox", {
        name: "Support MCP: support_window",
        exact: true,
      })
      .check();
    await page
      .getByLabel("Objective", { exact: true })
      .fill(
        "Use the mcp tool to call the selected support_window tool with {} as input. Report the returned supportWindowDays value. You must call mcp before answering.",
      );
    await page.getByRole("button", { name: "Start task", exact: true }).click();
    const progress = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Task progress", exact: true }),
    });
    await progress
      .getByText(/^(succeeded|failed|cancelled)$/)
      .waitFor({ timeout: 60000 });
    expect(await progress.getByText("succeeded", { exact: true }).count()).toBe(
      1,
    );
    expect(remote.state.calls).toBeGreaterThanOrEqual(2);
    expect(await progress.innerText()).toContain("30");
    expect(await page.locator("body").innerText()).not.toContain(
      "fixture-secret-token",
    );
    await page.screenshot({
      path: ".nxllm-dev/screenshots/mcp-tools.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page
        .locator("body")
        .evaluate((element) => element.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Revoke Support MCP", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Support MCP", exact: true })
      .waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  },
);
