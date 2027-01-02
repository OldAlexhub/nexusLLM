import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import fixture from "../../benchmarks/reasoning/routing-cases.json";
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
  if (context.task.result?.state === "fail" && page)
    console.log((await page.locator("body").innerText()).slice(-4000));
  await browser?.close();
  browser = undefined;
  page = undefined;
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
});
it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "routes browser chat from real completed CPU evaluation and preserves the decision in history",
  async () => {
    vi.stubEnv("NXLLM_LLAMA_SERVER", runtime);
    const env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "3072",
    });
    cleanup.push(env.cleanup);
    const { ctx } = env;
    const tenant = await ctx.tenants.create("Measured routing browser");
    const user = await ctx.identity.createUser({
      username: "routing-browser",
      displayName: "Routing browser",
      password: "correct horse routing browser",
      platformRole: "owner",
    });
    const installed = await ctx.models.importLocal(
      model,
      "reference",
      "Qwen routing model",
    );
    const suite = await ctx.evaluation.addSuite(
      tenant.id,
      user.id,
      "Arithmetic routing",
      fixture.selection,
    );
    const run = await ctx.evaluation.create(tenant.id, user.id, suite.id, [
      { label: installed.name, modelId: installed.id },
    ]);
    ctx.jobs.start(100);
    await expect
      .poll(
        async () => (await ctx.evaluation.list(tenant.id, user.id))[0]?.status,
        { timeout: 60000 },
      )
      .toBe("succeeded");
    const result = (await ctx.evaluation.list(tenant.id, user.id))[0]!;
    expect(result.results.filter((r) => r.passed).length).toBeGreaterThan(0);
    const app = await buildServer(ctx);
    cleanup.push(() => app.close());
    await app.listen({ host: "127.0.0.1", port: 0 });
    const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
    const session = await ctx.identity.createSession(user.id, tenant.id, {
      mfa: false,
      ip: null,
      userAgent: null,
    });
    browser = await chromium.launch({ channel: "msedge", headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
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
      .getByRole("button", { name: "AI Workspace", exact: true })
      .click();
    await page
      .getByLabel("Model", { exact: true })
      .selectOption(`evaluation:${run.id}`);
    await page
      .getByPlaceholder("Ask, explore, or create something…")
      .fill(fixture.heldOut[0]!.prompt);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const details = page.locator(".message.assistant .auto-reason");
    await details.locator("summary").waitFor({ timeout: 60000 });
    expect(await details.getByText(/Measured selection:/).isVisible()).toBe(false);
    await details.locator("summary").click();
    await page
      .getByText(/Measured selection: Qwen routing model/)
      .waitFor({ timeout: 60000 });
    const conversations = await ctx.chat.conversations(tenant.id, user.id);
    const messages = await ctx.chat.messages(tenant.id, conversations[0]!.id);
    const answer = messages.find((m) => m.role === "assistant")!;
    expect(answer.status).toBe("complete");
    expect((answer.meta as any).routing).toMatchObject({
      runId: run.id,
      modelId: installed.id,
      total: 4,
      eligibleCandidates: 1,
      passed: result.results.filter((r) => r.passed).length,
    });
    mkdirSync(".nxllm-dev/screenshots", { recursive: true });
    await page.screenshot({
      path: ".nxllm-dev/screenshots/evaluation-routing.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page
        .locator("body")
        .evaluate((element) => element.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(errors).toEqual([]);
  },
);
