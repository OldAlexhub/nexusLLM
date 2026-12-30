// node scripts/test-postgres.mjs --script --import tsx benchmarks/reasoning/vscode-build.mjs
import { testContext } from "../../tests/helpers.ts";
import { buildServer } from "../../apps/server/src/http/server.ts";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const { propose, applyPlan } = load("../../apps/vscode/builder.cjs");
const { makeConnection } = load("../../apps/vscode/client.cjs");
const { complete, describe, research } = load(
  "../../apps/vscode/conversation.cjs",
);
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw Error("Use disposable PostgreSQL.");
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
  NXLLM_MAX_THREADS: "4",
  NXLLM_RAM_BUDGET_MB: "8192",
});
const { ctx } = env;
const links = [];
let app, browser;
try {
  const tenant = await ctx.tenants.create("VS Code acceptance");
  const user = await ctx.identity.createUser({
    username: "coder-fixture",
    displayName: "Developer",
    password: randomUUID(),
    platformRole: "owner",
  });
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
    "reference",
  );
  await ctx.models.setDefault("chat", model.id);
  const agent = await ctx.agents.create(
    tenant.id,
    {
      name: "Developer",
      config: {
        modelId: model.id,
        tools: ["vscode", "vision", "research", "calculate"],
        boundaries: {
          mode: "hybrid",
          allowExternalResearch: true,
          semanticValidation: false,
        },
        instructions:
          "You are a practical software developer. Follow requested output formats exactly. Produce complete working code.",
        maxOutputTokens: process.env.NXLLM_CALCULATOR ? 1024 : 3000,
      },
    },
    user.id,
  );
  await ctx.agents.publish(tenant.id, agent.id, "test", user.id);
  const { key } = await ctx.apiKeys.create({
    tenantId: tenant.id,
    name: "Test editor",
    scopes: ["agents.invoke"],
    agentIds: [agent.id],
    createdBy: user.id,
  });
  app = await buildServer(ctx);
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const connection = makeConnection(
    base + "/agents/" + agent.slug + "/v1",
    key,
  );
  const signal = AbortSignal.timeout(400000);
  if (process.env.NXLLM_VSCODE_BROWSER) {
    const { navigate } = load("../../apps/vscode/browser-agent.cjs");
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: route.request().url().endsWith("/pricing")
          ? "<main>Standard membership costs 29 dollars per year.</main>"
          : '<main>Welcome. See <a href="/about">About</a> or <a href="/pricing">Membership pricing</a>.</main>',
      }),
    );
    const result = await navigate({
      start: "https://fixture.example.org/",
      goal: "Find the annual price of standard membership.",
      signal,
      progress: console.log,
      visit: async (url) => {
        await page.goto(url);
        return page;
      },
      choose: async (prompt, schema) =>
        JSON.parse(
          await complete(connection, {
            signal,
            prompt,
            schema,
            maxTokens: 850,
          }),
        ),
    });
    console.log(result);
    if (result.sources.length < 2 || !result.answer.includes("29"))
      throw Error("Browser task failed");
  } else if (process.env.NXLLM_VSCODE_MEDIA) {
    for (const folder of [ctx.config.runtimeDir, ctx.config.modelsDir]) {
      const link = join(folder, "studio-2");
      mkdirSync(folder, { recursive: true });
      symlinkSync(
        resolve(
          ".nxllm-dev",
          folder === ctx.config.runtimeDir ? "runtime" : "models",
          "studio-2",
        ),
        link,
        "junction",
      );
      links.push(link);
    }
    console.log(
      "Vision",
      await describe(
        connection,
        {
          format: "png",
          base64: readFileSync(
            ".nxllm-dev/studio2-acceptance/shapes.png",
          ).toString("base64"),
        },
        "What shapes and colors can you see?",
        signal,
      ),
    );
    await ctx.skills.configureProvider({ enabled: true, managed: true });
    console.log(
      "Web sources",
      (
        await research(
          connection,
          "MDN JavaScript Array map documentation",
          signal,
        )
      ).map((c) => c.url),
    );
  } else if (process.env.NXLLM_CALCULATOR) {
    const agent = load("../../apps/vscode/agent.cjs");
    const root = mkdtempSync(resolve(".nxllm-dev/Calculator-"));
    const sample = process.env.NXLLM_REPAIR_SAMPLE;
    const files = [];
    if (sample) {
      if (!/^Calculator-[a-zA-Z0-9]+$/.test(sample))
        throw Error("Use a generated calculator folder");
      for (const name of ["index.html", "style.css", "app.js"]) {
        const content = readFileSync(
          resolve(".nxllm-dev", sample, name),
          "utf8",
        );
        (await import("node:fs")).writeFileSync(join(root, name), content, {
          flag: "wx",
        });
        files.push({ path: name, content });
      }
    }
    const prompt = sample
      ? "Fix only app.js. The browser test clicking 2 + 3 = leaves 3 on screen. Keep the funny calculator modes. Use querySelectorAll('.operator') and each button's textContent, store left operand separately before accepting the second one, then compute on equals. Use concise ordinary JS, under 1600 characters. Only app.js changes."
      : "build me the funniest calculator using javascript";
    if (agent.route("Agent", prompt) !== "Build") throw Error("Routing failed");
    const plan = await agent.prepare(connection, {
      root,
      prompt,
      files,
      signal,
      progress: (message) => {
        if (!message.includes("characters")) console.log(message);
      },
    });
    if (!sample && !agent.canWrite(plan, "Workspace", []))
      throw Error("Expected workspace files");
    console.log(
      (await agent.commit(connection, plan, { root, signal })).answer,
    );
    console.log(plan.changes.map((f) => f.name));
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const page = await browser.newPage({
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    await page.route("**/*", (r) => {
      const file = [
        ...plan.changes,
        ...files.map((f) => ({ name: f.path })),
      ].find((f) => r.request().url() === "https://project.invalid/" + f.name);
      return file
        ? r.fulfill({
            path: join(root, file.name),
            headers: {
              "content-security-policy":
                "default-src 'self' 'unsafe-inline'; connect-src 'none'; form-action 'none'",
            },
          })
        : r.abort();
    });
    await page.goto("https://project.invalid/index.html");
    page.on("dialog", (d) => d.dismiss());
    for (const label of ["2", "+", "3", "="])
      await page
        .getByText(label, { exact: true })
        .first()
        .click({ timeout: 3000 });
    const result = await page.evaluate(() =>
      [...document.querySelectorAll("input,output,div,span,p,h1,h2")]
        .map((el) => el.value || el.innerText)
        .find((v) => /^5(?:\.0+)?(?:\s|$)/.test(v?.trim())),
    );
    console.log("Calculator result", result);
    if (!result) throw Error("Expected 5");
  } else {
    const root = mkdtempSync(resolve(".nxllm-dev/Counter-"));
    let chunks = 0;
    const prompt =
      "Build a tiny working counter web project using exactly index.html, style.css and app.js. Show an initial zero in #count and a button labeled Add that increments it each click. Link the CSS and JS correctly. Use a centered dark navy card, white text and a turquoise button.";
    const plan = await propose(connection, {
      root,
      prompt,
      signal,
      progress: () => chunks++,
    });
    console.log(
      "Project",
      root,
      plan.summary,
      plan.changes.map((f) => f.name),
      chunks,
    );
    await applyPlan(plan);
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const page = await browser.newPage({
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    await page.route("**/*", (route) => {
      const file = plan.changes.find(
        (f) => route.request().url() === "https://project.invalid/" + f.name,
      );
      return file
        ? route.fulfill({
            path: join(root, file.name),
            headers: {
              "content-security-policy":
                "default-src 'self'; connect-src 'none'; form-action 'none'",
            },
          })
        : route.abort();
    });
    await page.goto("https://project.invalid/index.html");
    const add = page.getByRole("button", { name: "Add" });
    await add.click({ timeout: 5000 });
    await add.click({ timeout: 5000 });
    if (
      (await page.locator("#count").innerText({ timeout: 2000 })).trim() !== "2"
    )
      throw Error("Counter did not update");
    console.log("Counter passed");
    const reply = await complete(connection, {
      signal,
      history: [
        { prompt: "My project is called Pinecone.", answer: "Got it." },
      ],
      prompt: "What did I name my project? Reply with only the name.",
    });
    console.log("Follow-up", reply);
    if (!/pinecone/i.test(reply)) throw Error("Lost context");
  }
} finally {
  await browser?.close();
  await app?.close();
  ctx.managedSearch.close();
  for (const link of links) unlinkSync(link);
  await env.cleanup();
}
