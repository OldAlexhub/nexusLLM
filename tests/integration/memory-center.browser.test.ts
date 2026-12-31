import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { openWorkspaceTools } from "../browser-navigation";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { mkdirSync } from "node:fs";
it("reviews real personal records, changes settings and tracks goal evidence", async () => {
  const env = await testContext(),
    { ctx } = env,
    app = await buildServer(ctx);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const tenantId = (await ctx.tenants.create("Fictional workspace")).id;
    const userId = (
      await ctx.identity.createUser({
        username: "cedar",
        displayName: "Cedar Vale",
        platformRole: "owner",
        password: "isolated browser fixture phrase",
      })
    ).id;
    const session = await ctx.identity.createSession(userId, tenantId, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    for (const content of [
      "My preferred name is Cedar.",
      "I prefer detailed examples for technical tutorials.",
      "My goal is to open a community library.",
      "We decided to pilot the lending service in June.",
      "Mira Vale manages Elm Library.",
    ])
      await ctx.memory.add({
        tenantId,
        userId,
        content,
        scope: "user",
        source: "user_stated",
      });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const url =
      "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1040 },
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page
      .context()
      .addCookies([
        { name: "nxllm_session", value: session.token, url, httpOnly: true },
      ]);
    await page.goto(url);
    await openWorkspaceTools(page);
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Memory", exact: true })
      .click();
    const box = page.locator(".mc");
    const button = (name: string) =>
      box.getByRole("button", { name, exact: true });
    await box.getByText(/Active goals/).waitFor();
    const capture = async (name: string) => {
      if (process.env.NEXUS_CAPTURE_MEMORY) {
        mkdirSync("docs/images", { recursive: true });
        await box.screenshot({ path: "docs/images/memory-" + name + ".png" });
      }
    };
    await capture("overview");
    await button("Privacy and Settings").click();
    await box
      .getByLabel("Acquisition", { exact: true })
      .selectOption("automatic");
    await button("Save settings").click();
    await box.getByRole("status").waitFor();
    expect((await ctx.memory.center.settings(tenantId, userId)).mode).toBe(
      "automatic",
    );
    await button("Goals").click();
    await box
      .getByText("My goal is to open a community library.", { exact: true })
      .click();
    await box.getByText("Edit record", { exact: true }).click();
    for (let j = 1; j <= 3; j++) {
      await button("Add milestone").click();
      await box
        .getByLabel("title " + j)
        .fill(
          ["Select a venue", "Recruit volunteers", "Open the doors"][j - 1]!,
        );
    }
    await box.getByLabel("evidence 1").fill("Hall reservation approved");
    await button("Save record").click();
    await box.getByText(/✓ Select a venue/).waitFor();
    await capture("goals");
    await button("Relationships").click();
    await box.locator(".mc-edge").waitFor();
    await button("About Me").click();
    await box.getByText("My preferred name is Cedar.", { exact: true }).click();
    await button("pin").click();
    await box.getByText(/◆ identity/).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await box.evaluate((e) => e.scrollWidth <= e.clientWidth + 2)).toBe(
      true,
    );
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
    await env.cleanup();
  }
}, 60000);
