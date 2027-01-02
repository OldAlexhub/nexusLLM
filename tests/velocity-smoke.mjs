// Run after building Studio. No network listener, account, database or inference.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { join } from "node:path";

const browser = await chromium.launch({
  executablePath: process.env.VELOCITY_BROWSER,
  headless: true,
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(4000);
  const errors = [],
    bodies = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  let release;
  const workspace = { id: "w", name: "Mock" };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://studio.invalid") return route.abort();
    const path = url.pathname;
    if (path === "/" || /^\/assets\/[\w.-]+\.(css|js)$/.test(path))
      return route.fulfill({
        path: join("apps/studio/dist", path === "/" ? "index.html" : path),
      });
    const endpoint = path.replace(/^\/api\/studio/, "");
    if (endpoint === "/conversations/c/messages") {
      bodies.push(route.request().postDataJSON());
      if (release !== undefined)
        await new Promise((done) => {
          release = done;
        });
      const events = [
        ["start", { modelId: "mock", adapterId: null, effort: "low" }],
        ["thinking", {}],
        ["delta", { text: " " }],
        ["delta", { text: "example" }],
        ["done", { status: "complete", stats: { ttftMs: 3, latencyMs: 7 } }],
      ];
      return route.fulfill({
        contentType: "text/event-stream",
        body: events
          .map(
            ([kind, data]) =>
              "event: " + kind + "\ndata: " + JSON.stringify(data) + "\n\n",
          )
          .join(""),
      });
    }
    const fixtures = {
      "/session": {
        user: { id: "u", displayName: "Test" },
        tenant: workspace,
        workspaces: [workspace],
        permissions: ["chat.use"],
      },
      "/models": { installed: [] },
      "/knowledge": { knowledgeBases: [] },
      "/routing": null,
      "/chat/automatic": { skills: [] },
      "/conversations": route.request().method() === "POST" ? { id: "c" } : [],
      "/conversations/c": {
        id: "c",
        title: "Fixture",
        messages: [{ role: "assistant", content: "example" }],
        profile: "balanced",
      },
    };
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        Object.hasOwn(fixtures, endpoint) ? fixtures[endpoint] : [],
      ),
    });
  });
  await page.goto("https://studio.invalid/#AI%20Workspace");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const open = () => button("Model & tools").click();
  const close = () => button("Done").click();
  const timing = page.getByLabel("Show reply timings"),
    compare = page.getByLabel("Compare consecutive replies");
  const summary = page.locator("summary").filter({ hasText: "Velocity" });
  const send = async () => {
    await page.getByLabel("Message", { exact: true }).fill("fixture");
    await button("Send").click();
    if (release === undefined) await button("Send").waitFor();
  };
  await open();
  assert(!(await timing.isChecked()) && !(await compare.isChecked()));
  await close();
  await send();
  assert.equal(await summary.count(), 0);
  await open();
  await compare.check();
  await close();
  await send();
  await summary.click();
  await page.getByText(/Baseline recorded/).waitFor();
  await send();
  if (!(await page.getByText(/Previous →/).isVisible())) await summary.click();
  await page.getByText(/Previous →/).waitFor();
  await open();
  await compare.uncheck();
  await timing.check();
  await close();
  await send();
  await summary.click();
  await page.getByText(/Server first activity.*3 ms/).waitFor();
  release = true;
  await send();
  await open();
  await timing.uncheck();
  await close();
  assert.equal(typeof release, "function");
  release();
  await button("Send").waitFor();
  assert.equal(await summary.count(), 0);
  release = undefined;
  await open();
  await compare.check();
  await close();
  await send();
  await summary.waitFor();
  await button("Start a new conversation").click();
  assert.equal(await summary.count(), 0);
  await send();
  await summary.click();
  await page.getByText(/Baseline recorded/).waitFor();
  release = true;
  await send();
  await button("Stop").click();
  await button("Send").waitFor();
  assert.equal(typeof release, "function");
  release();
  assert.equal(await summary.count(), 0);
  assert.equal(bodies.length, 8);
  for (const body of bodies) assert.deepEqual(body, bodies[0]);
  assert.deepEqual(errors, []);
  console.log(
    "PASS default off, independent timing and comparison, mid-stream disable, new chat reset, stop, unchanged request bodies",
  );
} finally {
  await browser.close();
}
