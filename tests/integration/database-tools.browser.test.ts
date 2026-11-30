import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser, type Page } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { testContext } from "../helpers";
import { databaseToolFixture } from "../database-tool-fixture";
import { buildServer } from "../../apps/server/src/http/server";
const runtime = join(
    process.cwd(),
    ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
  ),
  model = join(
    process.cwd(),
    ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf",
  );
let browser: Browser | undefined, page: Page | undefined;
const cleanup: (() => Promise<void>)[] = [];
afterEach(async (context) => {
  if (context.task.result?.state === "fail" && page)
    console.log((await page.locator("body").innerText()).slice(-5000));
  await browser?.close();
  browser = undefined;
  page = undefined;
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
});
it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "approves a scoped PostgreSQL lookup in Studio and uses it in a real CPU agent",
  async () => {
    const external = await databaseToolFixture();
    cleanup.push(external.cleanup);
    vi.stubEnv("NXLLM_LLAMA_SERVER", runtime);
    const env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "3072",
    });
    cleanup.push(env.cleanup);
    const { ctx } = env;
    const tenant = await ctx.tenants.create("Database browser company"),
      user = await ctx.identity.createUser({
        username: "database-browser",
        displayName: "Database browser",
        password: "correct horse database browser",
        platformRole: "owner",
      });
    await ctx.models.importLocal(model, "reference");
    const app = await buildServer(ctx);
    cleanup.push(() => app.close());
    await app.listen({ host: "127.0.0.1", port: 0 });
    ctx.jobs.start(100);
    const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
    const session = await ctx.identity.createSession(user.id, tenant.id, {
      mfa: false,
      ip: null,
      userAgent: null,
    });
    browser = await chromium.launch({ channel: "msedge", headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.context().addCookies([
      {
        name: "nxllm_session",
        value: session.token,
        url: base,
        httpOnly: true,
      },
    ]);
    await page.goto(base);
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Agents", exact: true })
      .click();
    await page
      .getByText("Connect a read-only database", { exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "Lookup name", exact: true })
      .fill(external.input.name);
    await page
      .getByRole("textbox", {
        name: "When should an agent use it?",
        exact: true,
      })
      .fill(external.input.description);
    await page
      .getByLabel("Private PostgreSQL connection URL", { exact: true })
      .fill(external.url);
    await page
      .getByRole("combobox", { name: "Connection protection", exact: true })
      .selectOption("loopback");
    await page
      .getByRole("textbox", { name: "Table", exact: true })
      .fill("inventory");
    await page
      .getByRole("textbox", {
        name: "Columns to return (comma separated)",
        exact: true,
      })
      .fill("sku,stock");
    await page
      .getByRole("textbox", {
        name: "Agent filter columns (comma separated, optional)",
        exact: true,
      })
      .fill("sku");
    await page
      .getByRole("textbox", {
        name: "Fixed workspace column (optional)",
        exact: true,
      })
      .fill("company");
    await page
      .getByRole("textbox", { name: "Required workspace value", exact: true })
      .fill("A");
    await page
      .getByRole("checkbox", { name: /I authorize this database connection/ })
      .check();
    await page
      .getByRole("button", { name: "Verify and approve lookup", exact: true })
      .click();
    await page
      .getByRole("heading", { name: external.input.name, exact: true })
      .waitFor();
    await page.getByRole("textbox", { name: "sku", exact: true }).fill("bolts");
    await page
      .getByRole("button", { name: "Test lookup", exact: true })
      .click();
    await page.getByRole("cell", { name: "17", exact: true }).waitFor();
    await page
      .getByRole("checkbox", {
        name: "Calculate and verify arithmetic",
        exact: true,
      })
      .uncheck();
    await page
      .getByRole("checkbox", { name: "Search selected knowledge", exact: true })
      .uncheck();
    await page
      .getByRole("checkbox", {
        name: "Read selected database lookups",
        exact: true,
      })
      .check();
    await page
      .getByRole("checkbox", { name: external.input.name, exact: true })
      .check();
    await page
      .getByRole("textbox", { name: "Objective", exact: true })
      .fill(
        "Use the approved inventory database lookup with sku bolts. Report the stock quantity returned by that lookup.",
      );
    await page.getByRole("button", { name: "Start task", exact: true }).click();
    await expect
      .poll(
        async () => (await ctx.automation.list(tenant.id, user.id))[0]?.status,
        { timeout: 60000 },
      )
      .toBe("succeeded");
    const run = await ctx.automation.require(
      tenant.id,
      (await ctx.automation.list(tenant.id, user.id))[0]!.id,
    );
    const reads = run.steps.filter(
      (s) => (s.action as any).tool === "database" && s.status === "complete",
    );
    expect(reads).toHaveLength(1);
    expect(JSON.stringify(reads[0]!.result)).toContain('"17"');
    expect(run.output).toMatch(/17/);
    expect(JSON.stringify(run)).not.toContain(external.password);
    expect(JSON.stringify(run)).not.toContain("private-b");
    await page.locator(".markdown p").filter({ hasText: /^17$/ }).waitFor();
    mkdirSync(".nxllm-dev/screenshots", { recursive: true });
    await page.screenshot({
      path: ".nxllm-dev/screenshots/database-tools.png",
      fullPage: true,
    });
    writeFileSync(
      ".nxllm-dev/database-tool-acceptance.json",
      JSON.stringify(
        {
          at: new Date().toISOString(),
          scope:
            "Real CPU planner and separate disposable PostgreSQL database; no production database",
          output: run.output,
          steps: run.steps,
          isolatedCompanyBStock: 42,
          expectedCompanyAStock: 17,
        },
        null,
        2,
      ),
    );
    expect(errors).toEqual([]);
  },
);
