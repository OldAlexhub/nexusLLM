import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
const requireLocal = createRequire(import.meta.url);
const { pageUrl, teach, read, validate } = requireLocal(
  "../../apps/vscode/routines.cjs",
);
const { projectUrl } = requireLocal("../../apps/vscode/client.cjs");
const { parseTask, perform, decodeLink } = requireLocal(
  "../../apps/vscode/tasks.cjs",
);
it("runs a reviewed sequence, follows one same-site link and reads fresh text on replay", async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const task =
      'Open Calculator then visit https://sample.invalid then follow "Details" and read the headings';
    const url = "https://example.org/agents/desk/v1";
    const link = decodeLink({
      authority: "old-alex-hub.nexus-local-companion",
      path: "/task",
      query: Buffer.from(JSON.stringify({ url, task })).toString("base64url"),
    });
    expect(link.url).toBe(url);
    const plan = parseTask(link.task);
    expect(plan.skills).toEqual(["desktop_apps", "browser_read"]);
    const launched: string[] = [];
    let count = 2;
    const visit = async (url: string) => {
      const page = await browser.newPage();
      await page.route("**/*", (r) =>
        r.fulfill({
          contentType: "text/html",
          body: url.endsWith("/details")
            ? "<h1>" + count + " available</h1>"
            : '<a href="/details">Details</a><a href="https://other.invalid">Leave</a>',
        }),
      );
      await page.goto(url);
      return page;
    };
    const runner = {
      visit,
      start: async (name: string) => launched.push(name),
    };
    expect((await perform(plan.steps, runner)).at(-1)).toBe("2 available");
    count = 7;
    expect((await perform(parseTask(task).steps, runner)).at(-1)).toBe(
      "7 available",
    );
    expect(launched).toEqual(["Calculator", "Calculator"]);
    await expect(
      perform(
        parseTask("Open https://sample.invalid then click Leave").steps,
        runner,
      ),
    ).rejects.toThrow(/another site/);
  } finally {
    await browser.close();
  }
});
it("keeps desktop tasks bounded to named actions", () => {
  expect(parseTask("Run automation Morning check").saved).toBe("Morning check");
  for (const raw of [
    "Open cmd.exe",
    "open Notepad & foo",
    "open https://127.0.0.1/",
    "visit https://user:pass@example.org",
    "open https://example.org then submit form",
    "open https://example.org/?token=test",
    "open file:///private",
  ])
    expect(() => parseTask(raw)).toThrow();
});
it("teaches a page reading, repeats it and leaves forms untouched", async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage();
    const url = "https://sample.invalid/stock";
    let units = 4;
    await page.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body:
          "<main><h1>Stock</h1><p>" +
          units +
          " units</p><form><input value='private'><button>Buy</button></form></main>",
      }),
    );
    await page.goto(url);
    await teach(page);
    for (const selector of ["h1", "p", "button", "input"])
      await page.locator(selector).click({ modifiers: ["Alt"] });
    const steps = validate(
      await page.evaluate(() => (window as any).__nexusReadingSteps),
    );
    expect(steps).toHaveLength(2);
    expect(JSON.stringify(steps)).not.toMatch(/units|Stock|private/);
    units = 7;
    await page.reload();
    expect(await read(page, { url, steps })).toEqual(["Stock", "7 units"]);
    await expect(read(page, { url: url + "/other", steps })).rejects.toThrow(
      "Unexpected page",
    );
  } finally {
    await browser.close();
  }
});
it("rejects executable or unsupported steps, URL secrets and insecure remote connections", () => {
  for (const value of [
    ["button"],
    ["script()"],
    ["body > div:nth-child(2), input"],
    [],
  ])
    expect(() => validate(value)).toThrow();
  for (const url of [
    "https://example.org/?key=secret",
    "file:///private",
    "https://user:secret@example.org",
  ])
    expect(() => pageUrl(url)).toThrow();
  expect(() => projectUrl("http://example.org/agents/test/v1")).toThrow();
  expect(projectUrl("http://127.0.0.1:8787/agents/test/v1/")).toBe(
    "http://127.0.0.1:8787/agents/test/v1",
  );
});
