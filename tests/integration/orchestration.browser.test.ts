import { chromium, type Browser } from "@playwright/test";
import { it, expect } from "vitest";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
it("selects a mode, calculates and replays one Studio routing decision without repeating the tool", async () => {
  const env = await testContext();
  const { ctx } = env,
    app = await buildServer(ctx);
  let browser: Browser | undefined;
  try {
    const t = (await ctx.tenants.create("Routing demo")).id;
    const u = (
      await ctx.identity.createUser({
        username: "demo",
        displayName: "Demo",
        platformRole: "owner",
        password: "disposable routing test",
      })
    ).id;
    const session = await ctx.identity.createSession(u, t, {
      mfa: false,
      ip: null,
      userAgent: null,
    });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const page = await browser.newPage({
      viewport: { width: 1400, height: 920 },
    });
    page.setDefaultTimeout(8000);
    await page
      .context()
      .addCookies([
        { name: "nxllm_session", value: session.token, url, httpOnly: true },
      ]);
    await page.goto(url + "/#AI%20Workspace");
    await page.getByLabel("Routing mode", { exact: true }).selectOption("fast");
    await page
      .getByPlaceholder("Ask, explore, or create something…")
      .fill("Can you calculate 19 plus 6?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page.locator(".route-summary summary").click();
    expect(await page.locator(".route-summary").innerText()).toMatch(
      /fast.*calculated/,
    );
    await page.getByText("Good choice", { exact: true }).click();
    await page.getByText("Feedback saved").waitFor();
    await page
      .getByRole("button", { name: "Model & tools", exact: true })
      .click();
    await page.getByText("Routing preferences & evidence").click();
    await page.getByText("Automatic tools", { exact: true }).waitFor();
    await page.getByLabel("Default routing").selectOption("deep");
    await page.getByText("Save routing", { exact: true }).click();
    await page.getByText("Saved for future requests.").waitFor();
    await page
      .locator(".route-settings summary")
      .filter({ hasText: "studio" })
      .last()
      .click();
    await page.getByText("Replay offline", { exact: true }).click();
    await page.getByText(/Offline selection/).waitFor();
    expect(await ctx.db.all("SELECT * FROM skill_runs")).toHaveLength(1);
    expect(
      await ctx.db.all(
        "SELECT * FROM routing_decisions WHERE feedback='approval'",
      ),
    ).toHaveLength(1);
  } finally {
    await browser?.close();
    await app.close();
    await env.cleanup();
  }
}, 35000);
