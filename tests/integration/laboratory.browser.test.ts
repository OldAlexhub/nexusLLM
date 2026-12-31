import { chromium, type Browser } from "@playwright/test";
import { it, expect, vi } from "vitest";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
const runtime = join(
  process.cwd(),
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const model = join(
  process.cwd(),
  ".nxllm-dev/models/qwen2.5-0.5b-instruct-q4_k_m.gguf",
);
it.skipIf(!existsSync(runtime) || !existsSync(model))(
  "starts a real Quick Check from Studio and verifies the rendered measurements and history",
  async () => {
    vi.stubEnv("NXLLM_LLAMA_SERVER", runtime);
    const env = await testContext({
      NXLLM_MAX_THREADS: "4",
      NXLLM_RAM_BUDGET_MB: "3072",
    });
    const { ctx } = env;
    const app = await buildServer(ctx);
    let browser: Browser | undefined;
    try {
      const t = (await ctx.tenants.create("Intelligence lab")).id;
      const u = (
        await ctx.identity.createUser({
          username: "lab-browser",
          displayName: "Lab administrator",
          password: "temporary disposable test password",
          platformRole: "owner",
        })
      ).id;
      await ctx.models.importLocal(model, "reference", "Qwen2.5 0.5B Instruct");
      ctx.jobs.start(100);
      await app.listen({ host: "127.0.0.1", port: 0 });
      const base =
        "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
      const session = await ctx.identity.createSession(u, t, {
        mfa: false,
        ip: null,
        userAgent: null,
      });
      browser = await chromium.launch({ channel: "msedge", headless: true });
      const page = await browser.newPage({
        viewport: { width: 1510, height: 1130 },
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page
        .context()
        .addCookies([
          {
            name: "nxllm_session",
            value: session.token,
            url: base,
            httpOnly: true,
          },
        ]);
      await page.goto(base + "/#Intelligence%20Laboratory");
      const lab = page.locator(".lab");
      const btn = (name: string) =>
        lab.getByRole("button", { name, exact: true });
      const shot = async (name: string) => {
        if (process.env.NX_LAB_SHOTS)
          await page.screenshot({
            path: "benchmarks/results/phase1-" + name + ".png",
          });
      };
      try {
        await lab
          .getByText("No evaluation selected")
          .waitFor({ timeout: 10000 });
        await btn("Run Evaluation").click();
        await shot("configure");
        await btn("Start evaluation").click();
        await lab
          .locator(".lstatus")
          .getByText(/succeeded/)
          .waitFor({ timeout: 90000 });
        const r = (await ctx.evaluation.lab.list(t, u))[0]!,
          s = r.lab_summary[0];
        expect(s.n).toBe(20);
        expect(await lab.locator(".lmetrics strong").first().innerText()).toBe(
          Math.round(100 * s.accuracy) + "%",
        );
        expect(await lab.locator(".lradar circle").count()).toBe(10);
        await shot("overview");
        await lab.locator(".lbar").first().click();
        expect(await lab.innerText()).toContain("2 matching results");
        await btn("Reset filters").click();
        expect(await lab.innerText()).toContain("20 matching results");
        for (const name of [
          "Model Comparison",
          "Capability Analysis",
          "Weakness Analysis",
          "Evaluation History",
          "Settings",
          "Benchmark Library",
        ])
          await btn(name).click();
        await btn("New case").click();
        await btn("Save as new pack").click();
        await lab.getByText("Saved revision 1").waitFor({ timeout: 8000 });
        await btn("Archive").click();
        await lab.getByText("Saved revision 2").waitFor({ timeout: 8000 });
        await btn("Overview").click();
        await page.setViewportSize({ width: 390, height: 844 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        ).toBe(true);
        expect(errors).toEqual([]);
      } catch (e) {
        console.log(
          errors,
          (await page.locator("body").innerText()).slice(-1600),
        );
        throw e;
      }
    } finally {
      await browser?.close();
      await app.close();
      await env.cleanup();
      vi.unstubAllEnvs();
    }
  },
  150000,
);
