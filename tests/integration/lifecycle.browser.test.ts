import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";

it("directs lifecycle work and emergency stops in a signed-in workspace", async () => {
  const env = await testContext(),
    { ctx } = env,
    app = await buildServer(ctx);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const t = (await ctx.tenants.create("Research Lab")).id,
      u = (
        await ctx.identity.createUser({
          username: "ferry",
          displayName: "Research Lab",
          platformRole: "owner",
          password: "synthetic local testing phrase",
        })
      ).id;
    const session = await ctx.identity.createSession(u, t, {
      ip: null,
      userAgent: null,
      mfa: false,
    });

    await ctx.automation.stop();
    await ctx.learning.configure([t, u, ""], {
      enabled: true,
      synthetic: true,
    });
    const name = "qwen2.5-0.5b-instruct-q4_k_m.gguf";
    const asset = resolve(".nxllm-dev/models", name);
    if (existsSync(asset)) {
      const model = await ctx.models.importLocal(asset, "reference", name);
      await ctx.models.setDefault("chat", model.id);
    } else {
      // This UI test never runs inference. Use a registry fixture on asset-free CI.
      await ctx.db.run(
        "INSERT INTO models(id,name,kind,file_path,file_size,created_at) VALUES('browser','Browser fixture','chat',?,0,now()::text)",
        [resolve("package.json")],
      );
      await ctx.models.setDefault("chat", "browser");
    }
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
    page.on("response", async (r) => {
      if (!r.ok() && r.url().endsWith("/api/studio/lifecycle")) {
        const op = r.request().postDataJSON().op;
        const message = (await r.json().catch(() => ({})))?.error?.message;
        errors.push(op + " failed with " + r.status() + " " + (message ?? ""));
        console.log(errors.at(-1));
      }
    });
    page.on("dialog", (d) => d.accept());
    await page.goto(url + "/#Control%20Center");
    const area = page.locator(".lc");
    const click = async (name: string) =>
      area.getByRole("button", { name, exact: true }).first().click();
    const see = async (text: string) =>
      area.getByText(text, { exact: true }).first().waitFor();
    const capture = async (name: string) => {
      if (process.env.NEXUS_CAPTURE) {
        mkdirSync("docs/images/lifecycle", { recursive: true });
        await area.screenshot({
          path: "docs/images/lifecycle/" + name + ".png",
        });
      }
    };
    await see("Manual operation");
    await click("Autopilot");
    await area.getByLabel("maintenance", { exact: true }).check();
    await area.getByLabel("learning", { exact: true }).check();
    await area.getByLabel("Record lifecycle events using references").check();
    await click("Add window");
    await click("Authorize Autopilot");
    await see("Policy saved.");
    expect((await ctx.lifecycle.current(t, u)).settings.mode).toBe("auto");
    await click("Campaigns");
    await area.getByLabel("Objective").fill("Practice transit arithmetic");
    await click("Save campaign");
    await see("Practice transit arithmetic");
    await area.getByText("Adjust allocation", { exact: true }).click();
    await area.getByLabel("Scheduling priority").fill("9");
    await area.getByLabel("Temporary priority").selectOption("7");
    await click("Update allocation");
    await see("Allocation updated.");
    await area.getByText(/Priority 9 .*Boost until/).waitFor();
    await click("Pause");
    await see("Resume");
    await click("Evidence");
    await click("daily");
    await see("Review saved.");
    await click("Overview");
    await see("Autopilot enabled");
    await capture("overview");
    await area.getByLabel("Ask about the system").fill("وقف التدريب لحد بكرة");
    await click("Ask NEXUS");
    await click("Pause training until tomorrow");
    await area.getByText(/Training pause saved/).waitFor();
    await click("Recovery");
    await click("Inspect storage");
    await see("Scan complete.");
    await click("Stop all background work");
    await area.getByText(/Stops in effect/).waitFor();
    await page.reload();
    await see("Background work stopped");
    await click("Review stops");
    await click("Release all");
    await area.getByText(/Stop released/).waitFor();
    expect(
      await area
        .getByRole("button", { name: "Release all", exact: true })
        .count(),
    ).toBe(0);
    expect((await ctx.lifecycle.controls()).stops).not.toContain("all");
    await click("Autopilot");
    await capture("policy");
    await page.setViewportSize({ width: 390, height: 844 });
    for (const tab of [
      "Overview",
      "Campaigns",
      "Autopilot",
      "Evidence",
      "Privacy",
      "Recovery",
      "Setup",
    ]) {
      await click(tab);
      expect(
        await page.evaluate(
          () => document.body.scrollWidth <= window.innerWidth + 1,
        ),
        tab,
      ).toBe(true);
      if (tab === "Recovery") await capture("mobile");
    }
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
    await env.cleanup();
  }
}, 60000);
