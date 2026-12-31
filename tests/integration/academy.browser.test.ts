import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";

it("reviews Academy plans and controls in a signed-in workspace", async () => {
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
    await page.goto(url + "/#Learning%20Center");
    const area = page.locator(".lc"),
      button = (name: string) =>
        area.getByRole("button", { name, exact: true }).first().click();

    await button("Learning Academy");
    await button("New objective");
    await area
      .getByLabel("Study request")
      .fill("Study percentages for transit planning");
    await area.getByLabel("Allow calculator assistance").check();
    await area.getByLabel("Practice limit").fill("5");
    await button("Preview curriculum");
    await area.getByText("Review curriculum", { exact: true }).waitFor();
    async function capture(name: string) {
      if (process.env.NEXUS_CAPTURE) {
        mkdirSync("docs/images/academy", { recursive: true });
        await page.screenshot({
          path: "docs/images/academy/" + name + ".png",
          fullPage: true,
        });
      }
    }
    await capture("curriculum");
    await button("Approve and start");
    await button("Pause");
    await button("Resume");
    await button("Pause");
    await button("Revise plan");
    await area
      .getByLabel("Study request")
      .fill("اتعلم اللهجة المصرية بشكل أفضل");
    await button("Preview curriculum");
    await area.getByText(/Revision 2/).waitFor();
    await button("Current Studies");
    expect(await area.getByRole("button", { name: "Inspect" }).count()).toBe(2);
    await button("Learning Objectives");
    await capture("objective");
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Curriculum");
    await capture("mobile");
    expect(
      await page.evaluate(
        () => document.body.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    await button("Learning Center");
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
    await env.cleanup();
  }
}, 60000);
