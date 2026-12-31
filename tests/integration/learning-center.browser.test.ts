import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { mkdirSync } from "node:fs";

it("scopes opt-in, analysis, candidate review and export to the signed-in workspace", async () => {
  const env = await testContext(),
    { ctx } = env,
    app = await buildServer(ctx);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const t = (await ctx.tenants.create("Ferry Lab")).id,
      u = (
        await ctx.identity.createUser({
          username: "ferry",
          displayName: "Ferry Lab",
          platformRole: "owner",
          password: "synthetic local testing phrase",
        })
      ).id;
    const session = await ctx.identity.createSession(u, t, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    const c = (
      await ctx.chat.createConversation(t, u, { title: "Arithmetic trials" })
    ).id;
    await ctx.memory.center.configure(t, u, {
      ...(await ctx.memory.center.settings(t, u)),
      training: true,
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const url =
      "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1040 },
    });
    await context.addCookies([
      { name: "nxllm_session", value: session.token, url, httpOnly: true },
    ]);
    const page = await context.newPage();
    page.setDefaultTimeout(8500);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "/#Learning%20Center");
    const area = page.locator(".lc"),
      button = (name: string) =>
        area.getByRole("button", { name, exact: true }).first().click();
    await button("Review privacy settings");
    for (const label of [
      "Enable collection",
      "Conversation evidence",
      "Correction collection",
      "Personal candidates",
      "Local dataset export",
    ])
      await area.getByLabel(label, { exact: true }).check();
    await button("Save settings");
    await area.getByText("Settings saved").waitFor();
    expect((await ctx.learning.policy([t, u, ""])).enabled).toBe(true);
    for (let i = 0; i < 14; i++) {
      const good = i >= 6;
      for (const [idx, text] of [
        String(13 + i) + "% of 500",
        String((13 + i) * 5 + (good ? 0 : 1)),
        ...(good
          ? []
          : ["That is incorrect. The correct answer is " + (13 + i) * 5]),
      ].entries()) {
        await ctx.db.run(
          "INSERT INTO messages(id,tenant_id,conversation_id,role,content,created_at) VALUES(?,?,?,?,?,?)",
          [
            "e" + i + "-" + idx,
            t,
            c,
            idx === 1 ? "assistant" : "user",
            text,
            new Date().toISOString(),
          ],
        );
      }
    }
    await button("Analyze now");
    await area.getByText("Analysis completed").waitFor();
    await button("Overview");
    await area.getByText(/Check percentages/).waitFor();
    const capture = async (name: string) => {
      if (process.env.NEXUS_CAPTURE) {
        mkdirSync("docs/images/learning", { recursive: true });
        await page.screenshot({
          path: "docs/images/learning/" + name + ".png",
        });
      }
    };
    await capture("overview");
    await button("Weakness Discovery");
    await area.getByText(/percentage · confirmed/).waitFor();
    await capture("weakness");
    await button("Training Candidates");
    await button("Inspect");
    await button("Approve candidate");
    await area.getByText("Saved", { exact: true }).waitFor();
    await button("Analyze now");
    await area.getByText("Analysis completed").waitFor();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button("Export approved records"),
    ]);
    expect(download.suggestedFilename()).toContain("personal");
    await button("Experience Explorer");
    await button("Inspect");
    await button("Close");
    await button("Learning Curriculum");
    await area
      .getByLabel("Learning objective")
      .fill("Prioritize Egyptian Arabic understanding");
    await button("Add objective");
    await area.getByText(/Prioritize Egyptian Arabic/).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Overview");
    await area.getByText(/Check percentages/).waitFor();
    expect(
      await area.evaluate((x) => x.scrollWidth - x.clientWidth),
    ).toBeLessThan(4);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
    await env.cleanup();
  }
}, 65000);
