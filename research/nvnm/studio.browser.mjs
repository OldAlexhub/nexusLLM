// Render the real component in an isolated page, with the measured study as the fixture.
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const study = JSON.parse(
  await readFile(
    process.argv[2] || "benchmarks/results/nvnm/study.json",
    "utf8",
  ),
);
const archive = JSON.parse(
  await readFile(
    "benchmarks/results/nvnm-phase15/MOHAMEDGAD/study.json",
    "utf8",
  ),
);
const bundle = await build({
  stdin: {
    contents:
      'import React from "react";import {createRoot} from "react-dom/client";import {Nvnm} from "./apps/studio/src/nvnm";createRoot(document.querySelector("main")).render(<Nvnm/>);',
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  outdir: "nvnm-preview",
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) =>
    route.request().url().endsWith("/api/studio/nvnm")
      ? route.fulfill({
          json: {
            study,
            enabled: false,
            historical: true,
            phase15: { archive },
          },
        })
      : route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><style>*{box-sizing:border-box}body{margin:0;font:15px sans-serif}</style><main></main>",
        }),
  );
  await page.goto("http://localhost/");
  for (const f of bundle.outputFiles)
    if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
  for (const f of bundle.outputFiles)
    if (f.path.endsWith(".js")) await page.addScriptTag({ content: f.text });
  await page.getByText(/Archived study/).waitFor({ timeout: 6000 });
  assert.equal(await page.locator("tbody tr").count(), study.history.length);
  assert.ok(await page.getByText("Start comparison").isDisabled());
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
    );
  }
  const download = page.waitForEvent("download", { timeout: 5000 });
  await page.getByText("Export JSON").click();
  assert.deepEqual(
    JSON.parse(await readFile(await (await download).path(), "utf8")),
    study,
  );
  await page.getByText("Phase 1.5 · Archive").click();
  await page.getByText("Independent prompt").click();
  await page.getByText("M Direct pipeline", { exact: true }).first().click();
  assert.equal(await page.locator("tbody tr").count(), archive.history.length);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
    );
  }
  const more = page.waitForEvent("download", { timeout: 5000 });
  await page.getByText("Export JSON").click();
  assert.deepEqual(
    JSON.parse(await readFile(await (await more).path(), "utf8")),
    archive,
  );
  assert.deepEqual(errors, []);
  console.log("NVNM archive, controls, mobile, desktop and download OK");
} finally {
  await browser.close();
}
