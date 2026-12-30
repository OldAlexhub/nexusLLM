import { it, expect } from "vitest";
import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
const requireLocal = createRequire(import.meta.url);
const { pageUrl, teach, read, validate } = requireLocal(
  "../../apps/vscode/routines.cjs",
);
const { projectUrl } = requireLocal("../../apps/vscode/client.cjs");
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
