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
const server = createServer(async (req, res) => {
  if (req.headers.authorization !== "Bearer fixture")
    return res.writeHead(401).end();
  if (req.url.endsWith("/info"))
    return res.end(
      JSON.stringify({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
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
  const schema = body.response_format?.json_schema.schema;
  const content = schema
    ? JSON.stringify(
        schema.properties.paths
          ? { summary: "Build a demo", paths: ["index.html", "app.js"] }
          : {
              content: body.messages
                .at(-1)
                .content.includes("Write only app.js")
                ? "console.log('demo');"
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
  await page.selectOption("#access", "Read only");
  const ask = async (text) => {
    await page.fill("#prompt", text);
    await page.click("#send");
  };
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
