// Actual application/mobile navigation check; no model or mocked API is used.
import assert from "node:assert/strict";
import { writeFile, mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { testContext } from "../../tests/helpers.ts";
import { buildServer } from "../../apps/server/src/http/server.ts";
const env = await testContext();
let app, browser;
const root = ".nxllm-dev/studio2-acceptance";
try {
  await mkdir(root, { recursive: true });
  const tenant = await env.ctx.tenants.create("Mobile acceptance");
  const user = await env.ctx.identity.createUser({
    username: "mobile-owner",
    displayName: "Owner",
    password: "disposable mobile acceptance account",
    platformRole: "owner",
  });
  const session = await env.ctx.identity.createSession(user.id, tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  app = await buildServer(env.ctx);
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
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
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "My Projects", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  const sidebarRight = () =>
    page.locator(".sidebar").evaluate((e) => e.getBoundingClientRect().right);
  await expect.poll(sidebarRight).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "AI Workspace", exact: true })
    .click();
  await expect.poll(sidebarRight).toBeLessThanOrEqual(1);
  await page.getByLabel("Message", { exact: true }).waitFor();
  const withinViewport = await page.evaluate(
    () => document.documentElement.scrollWidth <= innerWidth + 2,
  );
  assert.equal(withinViewport, true);
  assert.deepEqual(errors, []);
  await page.screenshot({
    path: `${root}/mobile-stable.png`,
    fullPage: true,
    animations: "disabled",
  });
  await writeFile(
    `${root}/mobile-evidence.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        passed: true,
        viewport: { width: 390, height: 844 },
        menuNavigation: true,
        sidebarClosedAfterNavigation: true,
        withinViewport,
        errors,
        scope:
          "Actual disposable application session and Edge browser; no inference or production access. Screenshot waits for the resize/navigation transition.",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Mobile navigation, closed drawer, composer and viewport passed.",
  );
} finally {
  await browser?.close();
  await app?.close();
  await env.cleanup();
}
