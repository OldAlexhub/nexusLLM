import { _electron } from "@playwright/test";
import { createServer } from "node:http";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  mkdirSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const tmp = mkdtempSync(join(tmpdir(), "nexus-app-test-")),
  root = join(tmp, "demo");
mkdirSync(root);
writeFileSync(join(root, "april notes.txt"), "local-only sample 946");
const modelRequests = [];
let holdPlan = false;
const server = createServer(async (req, res) => {
  if (req.headers.authorization !== "Bearer fixture")
    return res.writeHead(401).end();
  if (req.url.endsWith("/desktop"))
    return res.end(readFileSync("apps/desktop/release.json"));
  if (req.url.endsWith("/info"))
    return res.end(
      JSON.stringify({
        version: 1,
        capabilities: { desktopSkills: ["vscode"], editorResearch: true },
      }),
    );
  if (req.url === "/v1/models")
    return res.end(
      JSON.stringify({
        data: [{ id: "developer", nexus: { type: "specialist" } }],
      }),
    );
  let raw = "";
  for await (const data of req) raw += data;
  const body = JSON.parse(raw);
  modelRequests.push(raw);
  const schema = body.response_format?.json_schema.schema;
  if (holdPlan && schema?.properties.paths) {
    holdPlan = false;
    return;
  }
  if (body.nexus_skill) {
    return res.end(
      JSON.stringify({
        nexus: {
          skill: "research",
          citations: [
            { title: "Official docs", url: "https://example.com/docs" },
          ],
        },
        choices: [
          {
            message: {
              content:
                "Search verified [1]\n\nSources and retrieved evidence:\n\nEvidence",
            },
          },
        ],
      }),
    );
  }
  const content = schema
    ? JSON.stringify(
        schema.properties.paths
          ? { summary: "Build a demo", paths: ["index.html", "app.js"] }
          : {
              content: body.messages
                .at(-1)
                .content.includes("Write only app.js")
                ? body.messages.at(-1).content.includes("add the sun")
                  ? "console.log('sun');"
                  : "console.log('demo');"
                : '<main>Test</main><script src="app.js"></script>',
            },
      )
    : "Welcome to the workspace";
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(
    "data: " +
      JSON.stringify({
        choices: [{ delta: { content }, finish_reason: "stop" }],
      }) +
      "\n\ndata: [DONE]\n\n",
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let instance;
try {
  const args = ["--user-data-dir=" + join(tmp, "profile")];
  if (!process.env.NEXUS_PACKAGED) args.unshift(resolve("apps/desktop"));
  const executablePath = process.env.NEXUS_PACKAGED
    ? resolve("apps/desktop/dist/win-unpacked/Nexus AI Workspace.exe")
    : resolve("apps/desktop/node_modules/electron/dist/electron.exe");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  instance = await _electron.launch({
    executablePath,
    args,
    env,
    timeout: 25000,
  });
  const page = await instance.firstWindow();
  page.setDefaultTimeout(6500);
  page.on("pageerror", (e) => console.error("Window failed", e.message));
  await instance.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, root);
  await page.fill("#url", "http://127.0.0.1:" + server.address().port);
  await page.fill("#key", "fixture");
  await page.click("#connect");
  await page.waitForSelector("#folder");
  await page.click("#folder");
  await page.waitForSelector("#show");
  await page.screenshot({ path: resolve(".nxllm-dev/workspace-preview.png") });
  assert.equal(await page.inputValue("#access"), "Review");
  const ask = async (text, review = false) => {
    await page.fill("#prompt", text);
    await page.click("#send");
    await page.waitForSelector(
      review ? "#review .primary:enabled" : "#send[aria-label='Send']:enabled",
    );
  };
  {
    await page.waitForSelector('[data-mode="Files"]');
    await ask("can you see my pc ?");
    assert.match(await page.locator(".reply").last().innerText(), /live view/);
    await ask("if i ask you to search something in my pc, can you do it ?");
    assert.match(
      await page.locator(".reply").last().innerText(),
      /search a folder/,
    );
    await ask("search my pc for april");
    await page.waitForSelector(".match");
    await page.locator(".match button").first().click();
    await page.waitForSelector("pre:has-text('local-only sample 946')");
    await ask("rename it to may notes.txt");
    assert.equal(
      readFileSync(join(root, "may notes.txt"), "utf8"),
      "local-only sample 946",
    );
    assert(!existsSync(join(root, "april notes.txt")));
    assert.equal(modelRequests.length, 0);
    await page.click('[data-mode="Files"]');
    await ask("text:sample");
    assert.match(await page.locator(".match").last().innerText(), /may notes/);
    await ask("summarize it");
    assert.equal(modelRequests.length, 1);
    assert.match(modelRequests[0], /local-only sample 946/);
    await page.screenshot({ path: resolve(".nxllm-dev/workspace-files.png") });
    await page.selectOption("#mode", "Agent");
    await ask("Say hello");
    assert.equal(modelRequests.length, 2);
    assert.doesNotMatch(
      modelRequests[1],
      /april notes|may notes|local-only sample|text:sample/i,
    );
    if (process.env.NEXUS_PACKAGED) {
      await page.click("#update");
      await page.waitForFunction(
        () => !document.getElementById("update").disabled,
      );
      assert.equal(await page.locator("#notice").isVisible(), false);
    }
  }
  await page.selectOption("#access", "Read only");
  await ask("Hello, who built you ?");
  assert.match(
    await page.locator(".reply").last().innerText(),
    /Old Alex Hub, LLC developed the Nexus LLM application/,
  );
  const beforeIntro = modelRequests.length;
  await ask(
    "Hello, what is your name and what do you do best, and who developed you?",
  );
  const intro = await page.locator(".reply").last().innerText();
  assert.match(intro, /Nexus.*Old Alex Hub, LLC.*code/);
  assert.doesNotMatch(intro, /Qwen|Alibaba|Mohamed Gad|base model/i);
  assert.equal(modelRequests.length, beforeIntro);
  await ask("Remember that my project color is jade");
  await page.click("#new");
  await page.waitForSelector("#welcome");
  await ask("What do you remember?");
  assert.match(
    await page.locator(".reply").last().innerText(),
    /project color is jade/,
  );
  await ask("What color should I use?");
  assert.match(modelRequests.at(-1), /project color is jade/);
  await ask("Search the web who is Mohamed Gad");
  assert.equal(
    JSON.parse(modelRequests.at(-1)).nexus_skill.input.query,
    "who is Mohamed Gad",
  );
  assert.doesNotMatch(modelRequests.at(-1), /jade|april notes/);
  assert.equal(
    await page.locator(".reply").last().innerText(),
    "Search verified [1]",
  );
  await page.waitForSelector(".source:has-text('Official docs')");
  await ask("forget memory 1");
  await ask("rename may notes.txt to march notes.txt");
  assert(!existsSync(join(root, "march notes.txt")));
  await ask("Build a project");
  await page.waitForSelector("#notice");
  assert(!existsSync(join(root, "index.html")));
  await page.selectOption("#access", "Workspace");
  await ask("build me a javascript project");
  await page.waitForSelector(".reply:has-text('Saved in')");
  assert.equal(
    readFileSync(join(root, "app.js"), "utf8"),
    "console.log('demo');",
  );
  holdPlan = true;
  await page.fill("#prompt", "the earth is not showing, it looks like a void");
  await page.press("#prompt", "Enter");
  await page.waitForSelector("#progress:has-text('Planning project')");
  await page.fill("#prompt", "What changed?");
  await page.click("#queue");
  await page.waitForSelector("#queued button");
  await page.fill("#prompt", "maybe add the sun");
  await page.press("#prompt", "Enter");
  await page.fill("#prompt", "my draft");
  await page.waitForSelector("#send[aria-label='Send']:enabled");
  assert.equal(await page.inputValue("#prompt"), "my draft");
  assert.equal(
    readFileSync(join(root, "app.js"), "utf8"),
    "console.log('sun');",
  );
  assert.equal(
    JSON.parse(modelRequests.at(-1)).messages.at(-1).content,
    "What changed?",
  );
  assert.equal(
    await page.locator(".reply").last().innerText(),
    "Welcome to the workspace",
  );
  // Agent edits that include inspected workspace files need review even
  // in Workspace mode. Check that nothing changes until the diff is applied.
  await ask("Change the javascript project", true);
  assert.equal(
    readFileSync(join(root, "app.js"), "utf8"),
    "console.log('sun');",
  );
  assert.match(await page.locator("#review").textContent(), /Edit app\.js/);
  await page.click("#review .primary");
  await page.waitForSelector("#send[aria-label='Send']:enabled");
  assert.equal(
    readFileSync(join(root, "app.js"), "utf8"),
    "console.log('demo');",
  );
  await page.selectOption("#access", "Review");
  await ask("Change the javascript project");
  await page.waitForSelector(".failed");
  assert.match(await page.locator(".failed").last().innerText(), /unchanged/);
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ scripts: { build: "node build.cjs" } }),
  );
  writeFileSync(
    join(root, "build.cjs"),
    "require('node:fs').copyFileSync('index.html','result.html')",
  );
  await ask("run build");
  await page.waitForSelector("#notice");
  assert(!existsSync(join(root, "result.html")));
  await page.selectOption("#access", "Computer");
  await page.waitForSelector("#build");
  await ask("run build");
  await page.waitForSelector(".reply:has-text('Passed')");
  assert.equal(
    readFileSync(join(root, "result.html"), "utf8"),
    readFileSync(join(root, "index.html"), "utf8"),
  );
  assert(
    !readFileSync(join(tmp, "profile", "workspace.bin")).includes(
      Buffer.from("fixture"),
    ),
  );
  console.log(
    "Desktop smoke passed · session, folder, access, agent, writes, follow-up, encrypted storage, local npm build",
  );
} finally {
  await instance?.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
