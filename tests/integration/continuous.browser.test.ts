import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";

it("reviews continuous training in a signed-in workspace", async () => {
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
    await page.goto(url + "/#Training%20Center");
    const area = page.locator(".ct");
    await area.getByText("Resource monitor").waitFor();
    const capture = async (name: string) => {
      if (process.env.NEXUS_CAPTURE) {
        mkdirSync("docs/images/training", { recursive: true });
        await area.screenshot({
          path: "docs/images/training/" + name + ".png",
        });
      }
    };
    await capture("overview");
    await area.getByRole("button", { name: "New experiment" }).first().click();
    await area.getByLabel("Training mode").selectOption("optimize");
    await area.getByLabel("Search").selectOption("halving");
    await capture("experiment");
    await area.getByRole("button", { name: "Settings" }).click();
    await area.getByText("Privacy and permissions").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await capture("mobile");
    expect(
      await page.evaluate(
        () => document.body.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await app.close();
    await env.cleanup();
  }
}, 60000);
