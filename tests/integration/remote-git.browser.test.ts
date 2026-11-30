import { openWorkspaceTools } from "../browser-navigation";
import { chromium, type Browser } from "@playwright/test";
import { afterEach, expect, it, vi } from "vitest";
import { mkdirSync } from "node:fs";
import { zipSync, strToU8 } from "fflate";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { GithubRepository } from "../../apps/server/src/modules/coding/github";
import { gitBlobHash } from "../../apps/server/src/modules/coding/remotes";
import { newId, nowIso } from "../../apps/server/src/modules/shared";

let browser: Browser | undefined;
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  await browser?.close();
  browser = undefined;
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});

it("imports a remote branch, reviews a source fix and publishes an explicitly approved commit in Studio", async () => {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Remote browser");
  const user = await ctx.identity.createUser({
    username: "git-browser",
    displayName: "Git browser",
    password: "correct horse Git browser",
    platformRole: "owner",
  });
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Browser remote source", nowIso(), nowIso()],
  );
  const session = await ctx.identity.createSession(user.id, tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  const original = "export const add=(a:number,b:number)=>a-b;\n",
    revised = original.replace("a-b", "a+b");
  let head = "a".repeat(40);
  vi.spyOn(GithubRepository.prototype, "head").mockImplementation(
    async () => head,
  );
  vi.spyOn(GithubRepository.prototype, "tree").mockResolvedValue([
    {
      path: "math.ts",
      mode: "100644",
      type: "blob",
      sha: gitBlobHash(original),
    },
  ]);
  vi.spyOn(GithubRepository.prototype, "archive").mockResolvedValue(
    Buffer.from(zipSync({ "source-root/math.ts": strToU8(original) })),
  );
  vi.spyOn(GithubRepository.prototype, "blob").mockResolvedValue(original);
  const commit = vi
    .spyOn(GithubRepository.prototype, "commit")
    .mockImplementation(async (expected, _message, edits) => {
      expect(expected).toBe(head);
      expect(edits).toEqual([{ path: "math.ts", content: revised }]);
      head = "b".repeat(40);
      return head;
    });
  const app = await buildServer(ctx);
  cleanup.push(() => app.close());
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  await page.context().addCookies([
    {
      name: "nxllm_session",
      value: session.token,
      url: base,
      httpOnly: true,
    },
  ]);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await openWorkspaceTools(page);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Coding Workspace", exact: true })
    .click();
  await page.getByLabel("Project", { exact: true }).selectOption(project);
  await page.getByText("Import from GitHub", { exact: true }).click();
  await page.getByLabel("Repository owner", { exact: true }).fill("example");
  await page.getByLabel("Repository name", { exact: true }).fill("source");
  await page
    .getByLabel("GitHub token (optional)", { exact: true })
    .fill("github_pat_browser_fixture");
  await page
    .getByRole("button", { name: "Import GitHub branch", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Connected GitHub branch", exact: true })
    .waitFor();
  expect(await page.getByLabel("GitHub token (optional)").inputValue()).toBe(
    "",
  );
  await page.getByRole("button", { name: "math.ts", exact: true }).click();
  await page.getByLabel("Source editor", { exact: true }).fill(revised);
  await page
    .getByRole("button", { name: "Review edited file", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Apply to snapshot", exact: true })
    .click();
  await page.getByText(/Edit math.ts \/ applied/).waitFor();
  await page
    .getByRole("button", { name: "Review remote changes", exact: true })
    .click();
  await page
    .getByText(
      "1 changed file will be committed to example/source, branch main.",
      { exact: true },
    )
    .waitFor();
  const publish = page.getByRole("button", {
    name: "Publish reviewed commit",
    exact: true,
  });
  expect(await publish.isDisabled()).toBe(true);
  expect(commit).not.toHaveBeenCalled();
  await page.getByLabel("Commit message", { exact: true }).fill("Fix addition");
  await page
    .getByLabel("I reviewed these changes and approve publishing to main.", {
      exact: true,
    })
    .check();
  mkdirSync(".nxllm-dev/screenshots", { recursive: true });
  await page.screenshot({
    path: ".nxllm-dev/screenshots/coding-remote-review.png",
    fullPage: true,
  });
  await publish.click();
  await page
    .getByRole("link", { name: "commit bbbbbbbbbbbb", exact: true })
    .waitFor();
  expect(commit).toHaveBeenCalledOnce();
  expect(errors).toEqual([]);
  await page.getByText("Repository access", { exact: true }).click();
  await page
    .getByRole("button", { name: "Remove saved token", exact: true })
    .click();
  await page.getByText(/No token is saved/).waitFor();
});
