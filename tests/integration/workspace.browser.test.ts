import { chromium, type Browser, type Page } from "@playwright/test";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { VerificationClock } from "../../apps/server/src/modules/security/verification-clock";
import { totpCode } from "../../apps/server/src/modules/security/totp";
import { mkdirSync, writeFileSync } from "node:fs";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { newId, nowIso } from "../../apps/server/src/modules/shared";
import { storeFile } from "../../apps/server/src/modules/skills/files";

let env: Awaited<ReturnType<typeof testContext>>,
  app: Awaited<ReturnType<typeof buildServer>>,
  browser: Browser,
  page: Page;
let base: string,
  tenantId: string,
  userId: string,
  activeId: string,
  deleteId: string,
  privateId: string,
  artifactUrl: string;
const errors: string[] = [],
  checks: { name: string; state?: string }[] = [];
const folder = ".nxllm-dev/workspace-ux";
const headers = { "x-nexus-llm": "studio" };
async function message(id: string, role: string, content: string) {
  await env.ctx.db.run(
    "INSERT INTO messages(id,conversation_id,tenant_id,role,content,created_at) VALUES(?,?,?,?,?,?)",
    [newId("msg"), id, tenantId, role, content, nowIso()],
  );
}
const row = (name: string) =>
  page
    .locator(".conversation-row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
async function menu(name: string, action: string) {
  await row(name)
    .getByRole("button", { name: `Options for ${name}`, exact: true })
    .click();
  await row(name).getByRole("button", { name: action, exact: true }).click();
}
beforeAll(async () => {
  mkdirSync(folder, { recursive: true });
  env = await testContext();
  const tenant = await env.ctx.tenants.create("Workspace design acceptance");
  tenantId = tenant.id;
  const user = await env.ctx.identity.createUser({
    username: "workspace-owner",
    displayName: "Alex",
    password: "disposable workspace acceptance password",
    platformRole: "owner",
  });
  userId = user.id;
  const other = await env.ctx.identity.createUser({
    username: "another-user",
    displayName: "Other",
    password: "disposable second acceptance password",
    platformRole: null,
  });
  activeId = (
    await env.ctx.chat.createConversation(tenantId, userId, {
      title: "Planning the next release",
    })
  ).id;
  await message(
    activeId,
    "user",
    "Help me organize the next release into a short, practical plan.",
  );
  await message(
    activeId,
    "assistant",
    "Here is a practical starting point.\n\n### 1. Choose the essentials\nFocus on the workflows your team uses every day.\n\n### 2. Test the experience\nCheck desktop and mobile, including attachments and conversations.\n\n### 3. Ship with confidence\nKeep a verified backup and review the release checklist.",
  );
  deleteId = (
    await env.ctx.chat.createConversation(tenantId, userId, {
      title: "Old draft",
    })
  ).id;
  await message(
    deleteId,
    "user",
    "A disposable attachment example with quasarword in its message.",
  );
  await env.ctx.attachments.add(
    tenantId,
    userId,
    deleteId,
    "draft.txt",
    Buffer.from("Disposable attachment"),
  );
  const file = await storeFile(
    env.ctx.db,
    { tenantId, userId, conversationId: deleteId },
    {
      name: "draft.txt",
      mime: "text/plain",
      content: Buffer.from("Disposable generated result"),
    },
  );
  artifactUrl = file.url;
  privateId = (
    await env.ctx.chat.createConversation(tenantId, other.id, {
      title: "Hidden quasarword",
    })
  ).id;
  await env.ctx.chat.createConversation(tenantId, userId, {
    title: "خطة السفر 100%",
  });
  const session = await env.ctx.identity.createSession(userId, tenantId, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  app = await buildServer(env.ctx);
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.context().addCookies([
    {
      name: "nxllm_session",
      value: session.token,
      url: base,
      httpOnly: true,
    },
  ]);
  await page.goto(base + "/#AI%20Workspace");
});
afterEach(async (ctx) => {
  checks.push({ name: ctx.task.name, state: ctx.task.result?.state });
  if (ctx.task.result?.state === "fail") {
    await page.screenshot({
      path: `${folder}/failure.png`,
      fullPage: true,
      animations: "disabled",
    });
    console.log((await page.locator("body").innerText()).slice(-3500));
  }
});
afterAll(async () => {
  writeFileSync(
    `${folder}/evidence.json`,
    JSON.stringify(
      {
        at: nowIso(),
        scope:
          "Real Edge browser and disposable PostgreSQL. Seeded chat text for presentation; actual calculator skill for sending. No model-quality claims.",
        checks,
        errors,
      },
      null,
      2,
    ),
  );
  await browser?.close();
  await app?.close();
  await env?.cleanup();
});

it("answers desktop capability questions and offers a local review without running actions", async () => {
  const { ctx } = env;
  const conversation = await ctx.chat.createConversation(tenantId, userId, {});
  const ask = async (content: string) => {
    for await (const _ of ctx.chat.studioSend({
      tenantId,
      userId,
      conversationId: conversation.id,
      content,
      agentConfig: null,
      signal: AbortSignal.timeout(5000),
    })) {
    }
    return (await ctx.chat.messages(tenantId, conversation.id)).at(-1)!;
  };
  const answer = await ask(
    "can you control the pc, or access the web like for example go to a site and do something for me ?",
  );
  expect(answer.content).toContain("VS Code");
  expect(answer.content).toContain("Web research is off");
  expect((await ask("Open Calculator")).meta.desktop).toMatchObject({
    task: "Open Calculator",
  });
  expect(
    (await ask("Open https://example.org then submit the form")).meta.desktop,
  ).toBeUndefined();
  expect(
    (await ask("Run automation Morning check")).meta.desktop,
  ).toMatchObject({ task: "Run automation Morning check" });
  const chat = await browser.newPage({
    storageState: await page.context().storageState(),
  });
  try {
    await chat.addInitScript(
      (id) => sessionStorage.setItem("conversation", id),
      conversation.id,
    );
    await chat.goto(base + "/#AI%20Workspace");
    const buttons = chat.getByRole("button", { name: "Review in VS Code" });
    await buttons.first().waitFor({ timeout: 5000 });
    expect(await buttons.count()).toBe(2);
  } finally {
    await chat.close();
  }
});
it("signs in once with a current authenticator code when the server runs 63 seconds fast", async () => {
  const user = await env.ctx.identity.createUser({
    username: "clock-fixture",
    displayName: "Clock",
    password: "temporary time check password",
    platformRole: "owner",
  });
  const current = () => Date.now() - 63000;
  const corrected = new VerificationClock(
    true,
    async () => current() - performance.now(),
  );
  const getTime = corrected.now.bind(corrected);
  const clock = vi
    .spyOn(VerificationClock.prototype, "now")
    .mockImplementation(getTime);
  const login = await browser.newPage({
    viewport: { width: 390, height: 820 },
  });
  let attempts = 0;
  login.on("request", (req) => {
    if (req.url().endsWith("/api/studio/login")) attempts++;
  });
  try {
    const { secret } = await env.ctx.identity.beginTotp(user.id);
    await env.ctx.identity.confirmTotp(user.id, totpCode(secret, current()));
    await login.clock.setFixedTime(new Date(current()));
    await login.goto(base);
    await login.getByLabel("Username").fill(user.username);
    await login.getByLabel("Password").fill("temporary time check password");
    expect(await login.getByText("Check clocks again").count()).toBe(0);
    await login
      .getByLabel(/Verification code/)
      .fill(totpCode(secret, current()));
    const result = login.waitForResponse("**/api/studio/login");
    await login.getByRole("button", { name: "Sign in" }).click();
    expect((await result).status()).toBe(200);
    const session = await login.request.get(base + "/api/studio/session");
    expect((await session.json()).user?.id).toBe(user.id);
    expect(attempts).toBe(1);
    expect(clock).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
    await login.close();
  }
});

it("organizes private chats with persistent folder filters and pins", async () => {
  await page.getByRole("button", { name: "Model & tools" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await menu("Planning the next release", "Organize");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Folder").fill("Launches");
  await dialog.getByLabel("Pin to top").check();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("heading", { name: "Pinned", exact: true }).waitFor();
  await page.reload();
  const filter = page.getByLabel("Filter conversations by folder");
  await filter.selectOption({ label: "Launches" });
  await expect.poll(() => page.locator(".conversation-row").count()).toBe(1);
  expect(
    (await env.ctx.chat.conversation(tenantId, userId, activeId)).pinned,
  ).toBe(true);
  const forbidden = await page.request.patch(
    base + "/api/studio/conversations/" + privateId,
    { headers, data: { folder: "Launches", pinned: true } },
  );
  expect(forbidden.status()).toBe(404);
  await filter.selectOption({ label: "All conversations" });
  await row("Old draft").waitFor();
});
it("renames an existing conversation, persists the title and finds it by its new name", async () => {
  let resume!: () => void;
  const pending = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const loadingRoute = `**/api/studio/conversations/${activeId}`;
  await page.route(loadingRoute, async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page
      .getByRole("button", { name: "Planning the next release", exact: true })
      .click();
    await expect
      .poll(() =>
        page.locator(".chat-heading summary").getAttribute("aria-disabled"),
      )
      .toBe("true");
    expect(await page.locator(".chat-heading-title").innerText()).toContain(
      "Planning the next release",
    );
  } finally {
    resume();
  }
  await page
    .getByRole("heading", { name: "3. Ship with confidence", exact: true })
    .waitFor();
  await page.unroute(loadingRoute);
  await menu("Planning the next release", "Rename");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Conversation name").fill("   ");
  expect(
    await dialog.getByRole("button", { name: "Save name" }).isDisabled(),
  ).toBe(true);
  await dialog.getByLabel("Conversation name").fill("Release checklist");
  await dialog.getByRole("button", { name: "Save name" }).click();
  await expect
    .poll(() =>
      env.ctx.chat
        .conversation(tenantId, userId, activeId)
        .then((c) => c.title),
    )
    .toBe("Release checklist");
  const exported = await page.request.get(
    `${base}/api/studio/conversations/${activeId}/export`,
  );
  expect(exported.status()).toBe(200);
  expect(await exported.text()).toContain("Release checklist");
  await page.getByLabel("Search conversations").fill("checklist");
  await page
    .getByRole("button", { name: "Release checklist", exact: true })
    .waitFor();
  await expect.poll(() => page.locator(".conversation-row").count()).toBe(1);
  await page.getByRole("button", { name: "Clear conversation search" }).click();
  await page.reload();
  await page
    .getByRole("heading", { name: "3. Ship with confidence", exact: true })
    .waitFor();
  await page.screenshot({
    path: `${folder}/desktop.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Hide Studio navigation" }).click();
  await page.screenshot({
    path: `${folder}/focused.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Show Studio navigation" }).click();
});

it("searches titles and message content without exposing another user's chats, and keeps mutation authorization", async () => {
  const list = async (q: string) =>
    (
      await page.request.get(
        base + "/api/studio/conversations?q=" + encodeURIComponent(q),
      )
    ).json();
  expect((await list("السفر")).map((c: any) => c.title)).toEqual([
    "خطة السفر 100%",
  ]);
  expect((await list("%")).map((c: any) => c.title)).toEqual([
    "خطة السفر 100%",
  ]);
  expect((await list("quasarword")).map((c: any) => c.id)).toEqual([deleteId]);
  expect((await list("R")).some((c: any) => c.id === activeId)).toBe(true);
  for (const method of ["PATCH", "DELETE"]) {
    expect(
      (
        await page.request.fetch(
          `${base}/api/studio/conversations/${privateId}`,
          {
            method,
            headers,
            ...(method === "PATCH" ? { data: { title: "unauthorized" } } : {}),
          },
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.fetch(
          `${base}/api/studio/conversations/${activeId}`,
          {
            method,
            ...(method === "PATCH" ? { data: { title: "missing CSRF" } } : {}),
          },
        )
      ).status(),
    ).toBe(403);
  }
  expect(
    (
      await page.request.patch(`${base}/api/studio/conversations/${activeId}`, {
        headers,
        data: { title: "   " },
      })
    ).status(),
  ).toBe(400);
});

it("confirms deletion, cancels safely and cascades attachments and generated files without switching the active chat", async () => {
  await menu("Old draft", "Delete conversation");
  expect(
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete", exact: true })
      .evaluate((el) => getComputedStyle(el).color),
  ).toBe("rgb(255, 255, 255)");
  await page.screenshot({
    path: `${folder}/delete-dialog.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect
    .poll(() =>
      row("Old draft")
        .locator("summary")
        .evaluate((el) => document.activeElement === el),
    )
    .toBe(true);
  expect((await env.ctx.chat.conversation(tenantId, userId, deleteId)).id).toBe(
    deleteId,
  );
  await menu("Old draft", "Delete conversation");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect.poll(() => row("Old draft").count()).toBe(0);
  await page
    .getByRole("heading", { name: "3. Ship with confidence", exact: true })
    .waitFor();
  expect((await page.request.get(base + artifactUrl)).status()).toBe(404);
  for (const table of [
    "messages",
    "conversation_attachments",
    "generated_files",
  ])
    expect(
      (
        await env.ctx.db.all(`SELECT * FROM ${table} WHERE conversation_id=?`, [
          deleteId,
        ])
      ).length,
    ).toBe(0);
});

it("keeps a conversation and its messages visible when deletion fails", async () => {
  const endpoint = `**/api/studio/conversations/${activeId}`;
  await page.route(endpoint, (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: { message: "Temporary storage outage. Please retry." },
          }),
        })
      : route.continue(),
  );
  await menu("Release checklist", "Delete conversation");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("alert")
    .filter({ hasText: "Temporary storage outage" })
    .waitFor();
  expect((await env.ctx.chat.conversation(tenantId, userId, activeId)).id).toBe(
    activeId,
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await page.unroute(endpoint);
});

it("deletes the active chat, clears its saved selection and opens a usable empty composer", async () => {
  await page
    .locator(".chat-heading")
    .getByRole("button", { name: "Options for Release checklist" })
    .click();
  await page
    .locator(".chat-heading")
    .getByRole("button", { name: "Delete conversation" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await page.getByRole("heading", { name: "What’s on your mind?" }).waitFor();
  expect(
    await page.evaluate(() => sessionStorage.getItem("conversation")),
  ).toBeNull();
  await expect
    .poll(() =>
      page
        .getByLabel("Message", { exact: true })
        .evaluate((el) => document.activeElement === el),
    )
    .toBe(true);
  await page.reload();
  await page.getByRole("heading", { name: "What’s on your mind?" }).waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
});

it("offers working history, rename and delete controls on mobile and sends through the compact composer", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Show conversation history" }).click();
  await menu("خطة السفر 100%", "Rename");
  await page
    .getByRole("dialog")
    .getByLabel("Conversation name")
    .fill("Travel ideas");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save name" })
    .click();
  await page.getByRole("button", { name: "Travel ideas", exact: true }).click();
  await page
    .locator(".chat-heading-title")
    .getByText("Travel ideas")
    .waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Start a new conversation" }).click();
  const input = page.getByLabel("Message", { exact: true });
  await input.fill("Composing a message");
  await input.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    isComposing: true,
  });
  expect(await input.inputValue()).toBe("Composing a message");
  expect(
    await page.evaluate(() => sessionStorage.getItem("conversation")),
  ).toBeNull();
  await input.fill("First line");
  await input.press("Shift+Enter");
  await input.type("Second line");
  expect(await input.inputValue()).toBe("First line\nSecond line");
  expect((await input.boundingBox())!.height).toBeGreaterThan(60);
  await input.fill("Calculate 18% of 250");
  await input.press("Enter");
  await page.getByRole("button", { name: "Regenerate", exact: true }).waitFor();
  expect(
    await page.locator(".message.assistant .markdown").last().innerText(),
  ).toContain("45");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 2,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `${folder}/mobile.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Show conversation history" }).click();
  await menu("Travel ideas", "Delete conversation");
  await page.keyboard.press("Escape");
  await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
  expect(
    await page
      .getByRole("button", { name: "Travel ideas", exact: true })
      .isVisible(),
  ).toBe(true);
  await menu("Travel ideas", "Delete conversation");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect.poll(() => row("Travel ideas").count()).toBe(0);
  await page
    .getByRole("button", { name: "Close conversation history", exact: true })
    .click({ position: { x: 370, y: 200 } });
  expect(errors).toEqual([]);
});
