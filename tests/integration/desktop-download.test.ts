import { it, expect } from "vitest";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import release from "../../apps/desktop/release.json";
import { chromium } from "@playwright/test";

it("makes the verified release available to signed-in users and rejects a different installer", async () => {
  const env = await testContext();
  const { ctx } = env;
  const app = await buildServer(ctx);
  const dir = ctx.config.desktopDir!;
  const route = "/api/studio/desktop";
  const download = route + "/windows";
  try {
    const tenant = await ctx.tenants.create("Windows Downloads");
    const user = await ctx.identity.createUser({
      username: "download-owner",
      displayName: "Test owner",
      platformRole: "owner",
      password: randomUUID(),
    });
    const session = await ctx.identity.createSession(user.id, tenant.id, {
      ip: null,
      userAgent: null,
      mfa: false,
    });
    const headers = {
      cookie: "nxllm_session=" + session.token,
      "x-nexus-llm": "studio",
    };
    expect((await app.inject({ url: download })).statusCode).toBe(401);
    ctx.config.desktopDir = env.dir;
    expect((await app.inject({ url: route, headers })).json()).toMatchObject({
      available: false,
      canPublish: true,
    });
    expect((await app.inject({ url: download, headers })).statusCode).toBe(404);
    const response = await app.inject({
      method: "POST",
      url: download,
      headers: {
        ...headers,
        "content-type": "multipart/form-data; boundary=nxform",
      },
      payload:
        '--nxform\r\nContent-Disposition: form-data; name="installer"; filename="bad.exe"\r\nContent-Type: application/octet-stream\r\n\r\ninvalid\r\n--nxform--\r\n',
    });
    expect(response.statusCode).toBe(400);
    expect((await app.inject({ url: route, headers })).json().available).toBe(
      false,
    );
    ctx.config.desktopDir = dir;
    if (!existsSync(join(dir, release.name))) return;
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    expect((await app.inject({ url: route, headers })).json()).toMatchObject({
      available: true,
      sha256: release.sha256,
    });
    const file = await fetch(url + download, { headers });
    expect(file.headers.get("content-disposition")).toContain(release.name);
    expect(file.headers.get("content-length")).toBe(String(release.bytes));
    const hash = createHash("sha256");
    for await (const chunk of file.body as any) hash.update(chunk);
    expect(hash.digest("hex")).toBe(release.sha256);
    if (process.env.NEXUS_TEST_DOWNLOAD_UI) {
      const browser = await chromium.launch({
        headless: true,
        channel: "msedge",
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 1320, height: 780 },
        });
        await page
          .context()
          .addCookies([{ name: "nxllm_session", value: session.token, url }]);
        await page.goto(url + "/#Home");
        await page.locator(".download-exe").waitFor({ timeout: 8000 });
        await page
          .getByText("Setup and release details", { exact: false })
          .click({ timeout: 3000 });
        await page.locator(".release-steps").waitFor({ timeout: 4000 });
        ctx.config.desktopDir = env.dir;
        await page.reload();
        await page.getByText("Upload required").waitFor({ timeout: 5000 });
        expect(await page.getByText("Installer pending").count()).toBe(0);
        ctx.config.desktopDir = dir;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.locator(".download-exe").waitFor({ timeout: 5000 });
        ctx.config.desktopDir = env.dir;
        await page.reload();
        await page
          .getByRole("button", { name: "Check again" })
          .click({ timeout: 5000 });
        await page
          .locator('input[type="file"][accept=".exe"]')
          .setInputFiles(join(dir, release.name), { timeout: 5000 });
        await page.locator(".download-exe").waitFor({ timeout: 16000 });
        await page.screenshot({ path: ".nxllm-dev/downloads.png" });
        const [downloaded] = await Promise.all([
          page.waitForEvent("download", { timeout: 5000 }),
          page.locator(".download-exe").click(),
        ]);
        expect(downloaded.suggestedFilename()).toBe(release.name);
        expect(await downloaded.failure()).toBeNull();
      } finally {
        await browser.close();
      }
    }
  } finally {
    await app.close();
    await env.cleanup();
  }
}, 60000);
