import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { mkdirSync } from "node:fs";
it("keeps executing after Studio closes and reconnects to verified deliverables", async () => {
  const env = await testContext(),
    { ctx } = env,
    app = await buildServer(ctx);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const t = (await ctx.tenants.create("Harbor Lab")).id,
      u = (
        await ctx.identity.createUser({
          username: "harbor",
          displayName: "Harbor Lab",
          platformRole: "owner",
          password: "temporary local workspace phrase",
        })
      ).id;
    const auth = await ctx.identity.createSession(u, t, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    const c = await ctx.chat.createConversation(t, u, {
      title: "Service reliability",
    });
    await ctx.attachments.add(
      t,
      u,
      c.id,
      "operations.csv",
      Buffer.from(
        "provider,period,scheduled_hours,actual_hours,completed_trips,on_time_pct,revenue,complaints,vehicle_availability_pct\nNorth,2026-01,100,98,490,94,9800,2,96\nNorth,2026-02,100,80,360,75,7200,12,78\nSouth,2026-02,120,119,595,97,11900,3,98",
      ),
    );
    await app.listen({ host: "127.0.0.1", port: 0 });
    const url =
      "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
    const context = await browser.newContext({
      viewport: { width: 1440, height: 990 },
    });
    await context.addCookies([
      { name: "nxllm_session", value: auth.token, url, httpOnly: true },
    ]);
    const errors: string[] = [];
    context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(url + "/#AI%20Workspace");
    await page
      .getByText("Service reliability", { exact: true })
      .first()
      .click();
    await page
      .getByText("operations.csv", { exact: true })
      .first()
      .waitFor({ state: "attached" });
    await page.getByLabel("Assignment mode").selectOption("background");
    const prompt = page.getByPlaceholder(/Ask, explore/);
    await prompt.fill(
      "Compare transit providers and prepare a spreadsheet and chart",
    );
    await prompt.press("Enter");
    await page.locator(".task-card").waitFor();
    await page.close();
    const [task] = await ctx.db.all<{ id: string; status: string }>(
      "SELECT id,status FROM assignments",
    );
    expect(task?.status).toBe("queued");
    ctx.jobs.start(50);
    await expect
      .poll(
        async () => (await ctx.assignments.require(t, u, task!.id)).status,
        { timeout: 40000 },
      )
      .toBe("completed");
    const re = await context.newPage();
    re.setDefaultTimeout(10000);
    await re.goto(url + "/#Task%20Center");
    await re.locator(".tc-line").first().waitFor();
    const capture = async (name: string) => {
      if (process.env.NEXUS_CAPTURE) {
        mkdirSync("docs/images/tasks", { recursive: true });
        await re.screenshot({ path: "docs/images/tasks/" + name + ".png" });
      }
    };
    await capture("overview");
    await re.locator(".tc-line").first().click();
    await re.locator(".tc-file").filter({ hasText: ".xlsx" }).waitFor();
    await capture("results");
    const [download] = await Promise.all([
      re.waitForEvent("download"),
      re.locator(".tc-file").filter({ hasText: ".xlsx" }).click(),
    ]);
    expect(await download.failure()).toBeNull();
    await re
      .getByRole("button", { name: "New assignment", exact: false })
      .click();
    await re.getByPlaceholder(/Calculate 215/).fill("Compute 17 * 23");
    await re.getByRole("button", { name: "Create assignment" }).click();
    await re
      .getByText(/17 \* 23 = 391/)
      .last()
      .waitFor();
    await re.setViewportSize({ width: 390, height: 844 });
    expect(
      await re
        .locator(".tc")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 2),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
    await env.cleanup();
  }
}, 90000);
