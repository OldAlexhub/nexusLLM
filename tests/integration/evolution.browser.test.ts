import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { fingerprint } from "../../apps/server/src/modules/evolution/policy";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mkdirSync } from "node:fs";

it("reviews evolution evidence and edits a manual policy in a signed-in workspace", async () => {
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
    const e = ctx.evolution;
    await e.configure(t, u, {}, 0, "Review only");
    const archive = JSON.parse(
      readFileSync("benchmarks/results/phase9-competition.json", "utf8"),
    ).competition;
    const plan = {
      spec: archive.spec,
      rules: archive.policy,
      count: archive.rows.length,
      environment: archive.environment,
      arms: archive.arms.map((a: any, i: number) => ({
        ...a,
        ref: i
          ? archive.spec.challengers[0]
          : { modelId: archive.spec.foundation },
      })),
    };
    await ctx.db.run(
      "INSERT INTO evolution_runs(id,tenant_id,user_id,slot,version,revision,plan,hash,state,report,at,updated) VALUES('archived',?,?,'archive',0,1,?::jsonb,?,'rejected',?::jsonb,?,?)",
      [
        t,
        u,
        JSON.stringify(plan),
        fingerprint(plan),
        JSON.stringify(archive.report),
        Date.now(),
        Date.now(),
      ],
    );
    for (const m of archive.rows)
      await ctx.db.run(
        "INSERT INTO evolution_samples VALUES('archived',?,?,?,?::jsonb)",
        [m.target, m.index, m.trial, JSON.stringify(m)],
      );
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
    await page.goto(url + "/#Intelligence%20Evolution%20Center");
    const area = page.locator(".ev");
    await area.getByText("Challenger queue").waitFor();
    const capture = async (name: string) => {
      if (process.env.NEXUS_CAPTURE) {
        mkdirSync("docs/images/evolution", { recursive: true });
        await area.screenshot({
          path: "docs/images/evolution/" + name + ".png",
        });
      }
    };
    await capture("overview");
    const click = (name: string) =>
      area.getByRole("button", { name, exact: true }).click();
    await click("New competition →");
    await area.getByRole("combobox", { name: "Category" }).selectOption("math");
    await capture("arena");
    await click("Analysis");
    await area.getByText("Statistical analysis").waitFor();
    await capture("analysis");
    await click("Resource measurements");
    await area.getByText("Outcomes and resource samples").waitFor();
    await click("Inspect blinded examples");
    await area.getByText(archive.cases[0].prompt, { exact: true }).waitFor();
    for (const name of ["Approvals", "History", "Rollouts", "Settings"])
      await click(name);
    await area.getByLabel("Reason for change").fill("Review only");
    await click("Save policy");
    await area.getByText(/Policy v2/).waitFor();
    await click("Overview");
    await page.setViewportSize({ width: 390, height: 844 });
    await area
      .getByRole("button", { name: "Overview", exact: true })
      .click({ trial: true });
    await page.waitForFunction(
      () =>
        !document
          .getAnimations()
          .some(
            (a) =>
              a.playState === "running" &&
              Number.isFinite(a.effect?.getTiming().iterations),
          ),
    );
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
