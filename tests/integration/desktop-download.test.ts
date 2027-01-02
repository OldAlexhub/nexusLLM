import { it, expect } from "vitest";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { createHash, randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import release from "../../apps/desktop/release.json";
import companion from "../../apps/vscode/release.json";
import { chromium } from "@playwright/test";
import { Projects } from "../../apps/server/src/modules/projects";
import { createRequire } from "node:module";
import { stat, mkdir, writeFile } from "node:fs/promises";
const updates = createRequire(import.meta.url)(
  "../../apps/desktop/updates.cjs",
);

it("makes the verified release available to signed-in users and rejects a different installer", async () => {
  const env = await testContext();
  const { ctx } = env;
  const dir = ctx.config.desktopDir!;
  const keys = generateKeyPairSync("ed25519");
  await writeFile(
    join(env.dir, "update-key.pem"),
    keys.publicKey.export({ format: "pem", type: "spki" }),
  );
  ctx.config.desktopDir = join(env.dir, "dist");
  const app = await buildServer(ctx);
  ctx.config.desktopDir = dir;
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
    const project = await new Projects(ctx).create(
      tenant.id,
      user.id,
      {
        name: "Update client",
        description: "Test verified desktop updates",
        templateId: "custom",
      },
      { tools: ["vscode"] },
    );
    const agent = project.agent!;
    await ctx.agents.publish(tenant.id, agent.id, "v1", user.id);
    const { key } = await ctx.apiKeys.create({
      tenantId: tenant.id,
      name: "Updates",
      scopes: ["agents.invoke"],
      agentIds: [agent.id],
      createdBy: user.id,
    });
    const target = "/agents/" + agent.slug + "/v1";
    const auth = { authorization: "Bearer " + key };
    const editor = createRequire(import.meta.url)(
      "../../apps/vscode/client-release.cjs",
    )(keys.publicKey, true);
    const editorUrl = target + "/vscode";
    expect((await app.inject({ url: editorUrl + "/vsix" })).statusCode).toBe(
      401,
    );
    expect(
      (await app.inject({ url: editorUrl, headers: auth })).json().version,
    ).toBe(companion.version);
    expect(
      (await app.inject({ url: "/api/studio/vscode", headers })).json().version,
    ).toBe(companion.version);
    const vsDir = join(ctx.config.runtimeDir, "vscode-releases");
    await mkdir(vsDir, { recursive: true });
    const payload = Buffer.from("test VSIX");
    const ext = {
      ...companion,
      version: "9.1.1",
      bytes: payload.length,
      sha256: createHash("sha256").update(payload).digest("hex"),
    };
    const vsMeta = join(vsDir, "latest.json");
    await writeFile(join(vsDir, ext.sha256 + ".vsix"), payload);
    ext.signature = sign(null, updates.message(ext), keys.privateKey).toString(
      "base64",
    );
    await writeFile(vsMeta, JSON.stringify(ext));
    expect(
      (await app.inject({ url: editorUrl, headers: auth })).json().version,
    ).toBe(companion.version);
    ext.signature = sign(null, editor.message(ext), keys.privateKey).toString(
      "base64",
    );
    await writeFile(vsMeta, JSON.stringify(ext));
    expect(
      (await app.inject({ url: editorUrl, headers: auth })).json().version,
    ).toBe(ext.version);
    expect(
      (await app.inject({ url: editorUrl + "/vsix", headers: auth }))
        .rawPayload,
    ).toEqual(payload);
    await writeFile(vsMeta, "{}");
    expect(
      (await app.inject({ url: target + "/desktop/windows" })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ url: target + "/desktop", headers: auth })).json()
        .version,
    ).toBe(release.version);
    expect(
      (await app.inject({ url: download, headers: auth })).statusCode,
    ).toBe(401);
    expect(() =>
      updates.verifyRelease({ ...release, version: "99.0.0" }),
    ).toThrow("signature");
    expect(updates.newer("0.10.0", "0.9.9")).toBe(true);
    expect(updates.newer("0.1.0", "0.1.1")).toBe(false);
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
    const releases = join(ctx.config.runtimeDir, "desktop-releases");
    await mkdir(releases, { recursive: true });
    const testBytes = Buffer.from("test update");
    const next = {
      ...release,
      version: "9.2.0",
      bytes: testBytes.length,
      sha256: createHash("sha256").update(testBytes).digest("hex"),
    };
    next.signature = sign(
      null,
      updates.message(next),
      keys.privateKey,
    ).toString("base64");
    const latest = join(releases, "latest.json");
    await writeFile(latest, JSON.stringify(next));
    expect((await app.inject({ url: route, headers })).json().available).toBe(
      false,
    );
    await writeFile(join(releases, next.sha256 + ".exe"), testBytes);
    expect((await app.inject({ url: route, headers })).json().version).toBe(
      next.version,
    );
    expect(
      (await app.inject({ url: target + "/desktop/windows", headers: auth }))
        .rawPayload,
    ).toEqual(testBytes);
    await writeFile(latest, JSON.stringify({ ...next, version: "9.3.0" }));
    expect((await app.inject({ url: route, headers })).json().available).toBe(
      false,
    );
    ctx.config.desktopDir = dir;
    if (!existsSync(join(dir, release.name))) return;
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    const signal = AbortSignal.timeout(20000);
    const update = await updates.check(url + target, key, "0.1.0", signal);
    expect(update.sha256).toBe(release.sha256);
    expect(
      await updates.check(url + target, key, release.version, signal),
    ).toBeNull();
    const verified = await updates.download(
      url + target,
      key,
      update,
      env.dir,
      signal,
      () => {},
    );
    expect((await stat(verified)).size).toBe(release.bytes);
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
    // The local fetch pool can hold installer keep-alive sockets beyond this
    // test's deadline. Only this disposable server owns these connections.
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
    await env.cleanup();
  }
}, 60000);
