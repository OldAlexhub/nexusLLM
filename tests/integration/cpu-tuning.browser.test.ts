import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import type { TuningReport } from "../../apps/server/src/modules/diagnostics/tuning";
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
    console.log((await page.locator("body").innerText()).slice(-6000));
  await browser?.close();
  browser = undefined;
  page = undefined;
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
});
it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "measures real CPU thread counts in Studio and reviews a recommendation with undo",
  async () => {
    vi.stubEnv("NXLLM_LLAMA_SERVER", runtime);
    const env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "3072",
    });
    cleanup.push(env.cleanup);
    const { ctx } = env;
    const tenant = await ctx.tenants.create("CPU tuning browser");
    const user = await ctx.identity.createUser({
      username: "tuning-browser",
      displayName: "Tuning browser",
      password: "correct horse tuning browser",
      platformRole: "owner",
    });
    await ctx.models.importLocal(model, "reference", "CPU probe model");
    const before = await ctx.engine.resourceSettings();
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
      .getByRole("button", { name: "System Settings", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Measure CPU settings", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Download CPU measurements", exact: true })
      .waitFor({ timeout: 110000 });
    const report = await ctx.settings.get<TuningReport | null>(
      "resources.cpuTuning",
      null,
    );
    expect(report?.status).toBe("measured");
    expect(report?.samples).toHaveLength(12);
    expect(await ctx.engine.resourceSettings()).toEqual(before);
    expect((await ctx.engine.status()).budget.trainingReservedBytes).toBe(0);
    const apply = page.getByRole("button", {
      name: "Apply measured CPU setting",
      exact: true,
    });
    if (report!.recommendedThreads !== null) {
      expect(await apply.isDisabled()).toBe(true);
      await page
        .getByRole("checkbox", {
          name: "I reviewed the measurements and approve this thread setting.",
          exact: true,
        })
        .check();
      await apply.click();
      await page
        .getByText(
          "Measured CPU setting saved. Review previous settings below to undo it.",
          { exact: true },
        )
        .waitFor();
      expect(await ctx.engine.resourceSettings()).toEqual({
        ...before,
        threads: report!.recommendedThreads,
      });
      await page.getByText("Review previous settings", { exact: true }).click();
      await page
        .getByRole("button", { name: "Restore previous settings", exact: true })
        .click();
      await page
        .getByText("Previous resource settings restored.", { exact: true })
        .waitFor();
      expect(await ctx.engine.resourceSettings()).toEqual(before);
    } else {
      expect(await apply.count()).toBe(0);
    }
    console.log(
      JSON.stringify({
        cpuBrowser: {
          samples: report!.samples.length,
          recommendedThreads: report!.recommendedThreads,
          appliedAndUndone: report!.recommendedThreads !== null,
        },
      }),
    );
    mkdirSync(".nxllm-dev/screenshots", { recursive: true });
    await page.screenshot({
      path: ".nxllm-dev/screenshots/cpu-tuning.png",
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
