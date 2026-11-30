import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
const runtime = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const model = join(
  process.cwd(),
  ".nxllm-dev/models/nomic-embed-text-v1.5.Q4_K_M.gguf",
);
const comparisonModel = join(
  process.cwd(),
  ".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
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
  "reviews real embedding candidates and consolidates an approved fact while retaining archived sources",
  async () => {
    vi.stubEnv("NXLLM_LLAMA_SERVER", runtime);
    const env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: existsSync(comparisonModel) ? "6144" : "3072",
    });
    cleanup.push(env.cleanup);
    const { ctx } = env;
    const tenant = await ctx.tenants.create("Semantic browser");
    const user = await ctx.identity.createUser({
      username: "semantic-browser",
      displayName: "Memory Browser",
      password: "correct horse semantic browser",
      platformRole: "owner",
    });
    const installed = await ctx.models.importLocal(
      model,
      "reference",
      "Nomic semantic model",
    );
    await ctx.models.setDefault("embedding", installed.id);
    if (existsSync(comparisonModel)) {
      const chat = await ctx.models.importLocal(
        comparisonModel,
        "reference",
        "Qwen3 4B comparison",
      );
      await ctx.models.setDefault("chat", chat.id);
      await ctx.settings.set("resources", { maxContext: 4096, chatSlots: 1 });
    }
    const originals = [];
    for (const content of [
      "My refund window is 30 days.",
      "My refund window is 60 days.",
    ])
      originals.push(
        await ctx.memory.add({
          tenantId: tenant.id,
          userId: user.id,
          scope: "user",
          content,
          source: "owner_entered",
        }),
      );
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
      .getByRole("button", { name: "Memory", exact: true })
      .click();
    await page.getByText("Review related memories", { exact: true }).click();
    await page
      .getByRole("button", { name: "Find related memories", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Check a possible conflict", exact: true })
      .waitFor();
    expect(
      await page
        .getByRole("button", { name: "Save reviewed fact", exact: true })
        .isDisabled(),
    ).toBe(true);
    if (existsSync(comparisonModel)) {
      await page
        .getByRole("button", {
          name: "Compare meaning with local AI",
          exact: true,
        })
        .click();
      await page
        .getByText("AI assessment: conflict", { exact: true })
        .waitFor({ timeout: 120000 });
      for (const memory of originals)
        expect((await ctx.memory.require(tenant.id, memory.id)).status).toBe(
          "active",
        );
      expect(
        await page
          .getByRole("button", { name: "Save reviewed fact", exact: true })
          .isDisabled(),
      ).toBe(true);
      mkdirSync(".nxllm-dev/screenshots", { recursive: true });
      await page.screenshot({
        path: ".nxllm-dev/screenshots/memory-comparison.png",
        fullPage: true,
      });
    }
    await page
      .getByLabel("Approved consolidated fact", { exact: true })
      .fill("My refund window is 30 days.");
    await page
      .getByRole("checkbox", {
        name: "I reviewed both sources and approve this fact. Archive the two originals.",
      })
      .check();
    await page
      .getByRole("button", { name: "Save reviewed fact", exact: true })
      .click();
    await page
      .getByText(
        "Approved fact saved; both originals archived. Run a new scan to review more.",
        { exact: true },
      )
      .waitFor();
    for (const memory of originals)
      expect((await ctx.memory.require(tenant.id, memory.id)).status).toBe(
        "archived",
      );
    const active = await ctx.memory.list(tenant.id, {
      scope: "user",
      userId: user.id,
      status: "active",
    });
    expect(active).toHaveLength(1);
    expect(active[0]!.content).toBe("My refund window is 30 days.");
    expect(active[0]!.embedded).toBe(true);
    await page.getByText("Consolidation history", { exact: true }).click();
    expect(
      await page
        .locator("blockquote")
        .filter({ hasText: "My refund window is 60 days." })
        .count(),
    ).toBe(1);
    mkdirSync(".nxllm-dev/screenshots", { recursive: true });
    await page.screenshot({
      path: ".nxllm-dev/screenshots/memory-semantic.png",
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
  300000,
);
