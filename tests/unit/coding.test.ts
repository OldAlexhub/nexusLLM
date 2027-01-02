import { afterEach, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { testContext } from "../helpers";
import { newId, nowIso } from "../../apps/server/src/modules/shared";
import { parseRepository } from "../../apps/server/src/modules/coding/parser";
import { gitDiff } from "../../apps/server/src/modules/coding/diff";
import * as inference from "../../apps/server/src/modules/chat/inference";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
const zip = (files: Record<string, string>) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([path, content]) => [
          path,
          strToU8(content),
        ]),
      ),
    ),
  );
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Coding tests");
  const user = await ctx.identity.createUser({
    username: "coder",
    displayName: "Coder",
    password: "correct horse coding tests",
    platformRole: "owner",
  });
  const other = await ctx.identity.createUser({
    username: "other-coder",
    displayName: "Other",
    password: "correct horse other coding tests",
    platformRole: "owner",
  });
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Source", nowIso(), nowIso()],
  );
  const repository = await ctx.coding.importZip(
    tenant.id,
    user.id,
    project,
    "source.zip",
    zip({
      "src/math.ts":
        "export function add(a: number, b: number) { return a - b; }\n",
      "src/index.ts": "export { add } from './math.js';\n",
      "package.json": "{}\n",
    }),
  );
  return { ...env, tenant, user, other, project, repository };
}

it("indexes source symbols and imports as data, preserves paths and excludes generated files and common secrets", async () => {
  const result = await parseRepository({
    zip: zip({
      "repo/src/math.ts":
        "import { readFile } from 'node:fs'; export function add(a:number,b:number) { return a+b; }\nprocess.exit(99);",
      "repo/src/broken.ts": "export function broken( {",
      "repo/data.json": "{bad json}",
      "repo/.env": "PASSWORD=private",
      "repo/node_modules/test.js": "throw new Error('not executed')",
      "repo/key.pem": "private",
      "repo/README.md": "# Source",
    }),
  });
  expect(result.skipped).toBe(3);
  expect(result.files).toHaveLength(4);
  const source = result.files.find((f) => f.path === "repo/src/math.ts")!;
  expect(source.symbols.some((s) => s.name === "add")).toBe(true);
  expect(source.imports).toEqual(["node:fs"]);
  expect(source.diagnostics).toEqual([]);
  expect(
    result.files.find((f) => f.path.endsWith("broken.ts"))!.diagnostics.length,
  ).toBeGreaterThan(0);
  expect(
    result.files.find((f) => f.path.endsWith("data.json"))!.diagnostics.length,
  ).toBeGreaterThan(0);
});

it("rejects traversal, absolute paths, case collisions, binary data and expanded ZIP limits", async () => {
  for (const path of [
    "../escape.ts",
    "/root.ts",
    "C:/source.ts",
    "folder/../source.ts",
    "folder/CON.ts",
  ])
    await expect(
      parseRepository({ zip: zip({ [path]: "export const x=1" }) }),
    ).rejects.toThrow(/unsafe/);
  await expect(
    parseRepository({ zip: zip({ "A.ts": "", "a.ts": "" }) }),
  ).rejects.toThrow(/colliding/);
  await expect(
    parseRepository({ zip: zip({ "a.ts": "bad\0text" }) }),
  ).rejects.toThrow(/UTF-8/);
  await expect(
    parseRepository({ zip: zip({ "bomb.ts": "a".repeat(200001) }) }),
  ).rejects.toThrow(/exceeds/);
  await expect(
    parseRepository({
      zip: zip(
        Object.fromEntries(
          Array.from({ length: 1001 }, (_, i) => [`${i}.ts`, ""]),
        ),
      ),
    }),
  ).rejects.toThrow(/exceeds/);
  await expect(
    parseRepository({ files: [{ path: ".env", content: "secret" }] }),
  ).rejects.toThrow(/excluded/);
});

it("exports patches that real Git checks and applies byte-for-byte, including Unicode, CRLF, BOM and empty files", async () => {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const root = join(env.dir, "git-patches");
  mkdirSync(root);
  const cases: [string, string | null, string | null][] = [
    ["src/math.ts", "export const n=1;\n", "export const n=2;\n"],
    [
      "folder with spaces/caf\u00e9.ts",
      "\ufeffconst n=1;\r\n",
      "\ufeffconst n=2;\r\n",
    ],
    ["no-newline.txt", "before", "after"],
    ["added.txt", null, "new\n"],
    ["deleted.txt", "old\n", null],
    ["empty-new.txt", null, ""],
    ["empty-old.txt", "", null],
    ["was-empty.txt", "", "text"],
    ["now-empty.txt", "text", ""],
  ];
  for (const [path, before] of cases)
    if (before !== null) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), before);
    }
  const patch = join(env.dir, "changes.patch");
  writeFileSync(
    patch,
    cases.map(([path, before, after]) => gitDiff(path, before, after)).join(""),
  );
  const git = (args: string[]) =>
    execFileSync("git", ["-c", "core.autocrlf=false", ...args], {
      cwd: root,
      windowsHide: true,
      encoding: "utf8",
    });
  git(["init", "--quiet"]);
  git(["apply", "--check", patch]);
  git(["apply", patch]);
  for (const [path, , after] of cases)
    if (after === null) expect(existsSync(join(root, path))).toBe(false);
    else expect(readFileSync(join(root, path), "utf8")).toBe(after);
});

it("keeps repositories private, resolves relative dependencies and applies only reviewed current patches", async () => {
  const { ctx, tenant, user, other, repository } = await fixture();
  expect(await ctx.coding.list(tenant.id, other.id)).toEqual([]);
  for (const action of [
    () => ctx.coding.files(tenant.id, other.id, repository.id),
    () => ctx.coding.search(tenant.id, other.id, repository.id, "add"),
    () => ctx.coding.remove(tenant.id, other.id, repository.id),
  ])
    await expect(action()).rejects.toThrow(/not found/);
  const foreign = await ctx.tenants.create("Other company");
  await expect(
    ctx.coding.files(foreign.id, user.id, repository.id),
  ).rejects.toThrow(/not found/);
  expect(
    (await ctx.coding.files(tenant.id, user.id, repository.id)).files.find(
      (f) => f.path === "src/index.ts",
    )!.dependencies,
  ).toContainEqual({
    specifier: "./math.js",
    path: "src/math.ts",
    external: false,
  });
  expect(
    await ctx.coding.search(tenant.id, user.id, repository.id, "a - b"),
  ).toHaveLength(1);
  const original = await ctx.coding.file(
    tenant.id,
    user.id,
    repository.id,
    "src/math.ts",
  );
  const edit = {
    path: original.path,
    beforeSha: original.sha256,
    content: original.content.replace("a - b", "a + b"),
  };
  const patch = await ctx.coding.propose(
    tenant.id,
    user.id,
    repository.id,
    1,
    "Fix addition",
    [edit],
  );
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, original.path))
      .content,
  ).toBe(original.content);
  await expect(
    ctx.coding.decide(tenant.id, other.id, repository.id, patch.id, true),
  ).rejects.toThrow(/not found/);
  const decisions = await Promise.allSettled(
    [true, true].map((apply) =>
      ctx.coding.decide(tenant.id, user.id, repository.id, patch.id, apply),
    ),
  );
  expect(decisions.filter((d) => d.status === "fulfilled")).toHaveLength(1);
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, original.path))
      .content,
  ).toBe(edit.content);
  await expect(
    ctx.coding.propose(tenant.id, user.id, repository.id, 1, "Stale", [edit]),
  ).rejects.toThrow(/changed/);
  await expect(
    ctx.coding.propose(tenant.id, user.id, repository.id, 2, "Stale SHA", [
      edit,
    ]),
  ).rejects.toThrow(/changed/);
  const stored = await ctx.coding.change(
    tenant.id,
    user.id,
    repository.id,
    patch.id,
  );
  expect(stored.status).toBe("applied");
  expect(
    (await ctx.coding.changes(tenant.id, user.id, repository.id))[0],
  ).not.toHaveProperty("diff");
  await ctx.coding.removeChange(tenant.id, user.id, repository.id, patch.id);
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, original.path))
      .content,
  ).toBe(edit.content);
});

it("blocks syntax-error patches and stale imports, and removes private job source with its repository", async () => {
  const { ctx, tenant, user, project, repository } = await fixture();
  const original = await ctx.coding.file(
    tenant.id,
    user.id,
    repository.id,
    "src/math.ts",
  );
  const patch = await ctx.coding.propose(
    tenant.id,
    user.id,
    repository.id,
    1,
    "Broken edit",
    [
      {
        path: original.path,
        beforeSha: original.sha256,
        content: "export function add( {",
      },
    ],
  );
  expect(patch.diagnostics.length).toBeGreaterThan(0);
  await expect(
    ctx.coding.decide(tenant.id, user.id, repository.id, patch.id, true),
  ).rejects.toThrow(/syntax/);
  await ctx.coding.decide(tenant.id, user.id, repository.id, patch.id, false);
  const valid = await ctx.coding.propose(
    tenant.id,
    user.id,
    repository.id,
    1,
    "New source",
    [{ path: "new.ts", beforeSha: null, content: "export const x=1;" }],
  );
  await ctx.coding.importZip(
    tenant.id,
    user.id,
    project,
    "replacement.zip",
    zip({ "src/math.ts": "export const x=2;" }),
  );
  await expect(
    ctx.coding.decide(tenant.id, user.id, repository.id, valid.id, true),
  ).rejects.toThrow(/changed/);
  const job = await ctx.jobs.enqueue(
    "coding.propose",
    "Private source",
    { repositoryId: repository.id, files: [original] },
    { tenantId: tenant.id, createdBy: user.id },
  );
  expect(
    await ctx.jobs.list({ tenantId: tenant.id, privateUserId: "other-user" }),
  ).toEqual([]);
  await ctx.coding.remove(tenant.id, user.id, repository.id);
  await expect(ctx.jobs.require(job.id)).rejects.toThrow(/not found/);
  expect(
    await ctx.db.all("SELECT * FROM coding_files WHERE repository_id=?", [
      repository.id,
    ]),
  ).toEqual([]);
});

it("corrects syntax once, checkpoints the reviewed patch and preserves the durable attempt budget on recovery", async () => {
  const { ctx, tenant, user, repository } = await fixture();
  const release = vi.fn();
  vi.spyOn(ctx.chat, "chooseModel").mockResolvedValue({
    id: "test-model",
  } as any);
  const prepare = vi.spyOn(ctx.chat, "prepare").mockImplementation(
    async (input) =>
      ({
        lease: { release },
        model: { name: "Test model" },
        params: { messages: input.history },
        droppedMessages: 0,
      }) as any,
  );
  const answer = vi
    .spyOn(inference, "complete")
    .mockResolvedValueOnce({
      content: JSON.stringify({
        edits: [{ path: "src/math.ts", content: "export function add( {" }],
      }),
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    } as any)
    .mockResolvedValueOnce({
      content: JSON.stringify({
        edits: [
          {
            path: "src/math.ts",
            content: "export function add(a:number,b:number) { return a+b; }\n",
          },
        ],
      }),
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    } as any);
  const job = await ctx.coding.request(tenant.id, user.id, repository.id, {
    instruction: "Fix addition",
    paths: ["src/math.ts"],
  });
  await expect(
    ctx.coding.request(tenant.id, user.id, repository.id, {
      instruction: "Fix addition",
      paths: ["src/math.ts"],
    }),
  ).rejects.toThrow(/already/);
  ctx.jobs.start(25);
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(job.id)).status).toBe("succeeded"),
    { timeout: 15000 },
  );
  expect(answer).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledTimes(2);
  expect(prepare.mock.calls[1]![0].query).toContain("Diagnostics: src/math.ts");
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, "src/math.ts"))
      .content,
  ).toContain("a - b");
  const saved = await ctx.jobs.require(job.id);
  expect(saved.result).toMatchObject({ attempts: 2, diagnostics: [] });
  expect(saved.payload.codingAttempts).toBe(2);
  await ctx.db.run(
    "UPDATE jobs SET status='queued',result=NULL,finished_at=NULL WHERE id=?",
    [job.id],
  );
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(job.id)).status).toBe("succeeded"),
    { timeout: 10000 },
  );
  expect(answer).toHaveBeenCalledTimes(2);
  expect(
    await ctx.db.all(
      "SELECT id FROM usage_events WHERE endpoint='coding.propose'",
    ),
  ).toHaveLength(2);
  expect(
    await ctx.coding.changes(tenant.id, user.id, repository.id),
  ).toHaveLength(1);
});

it("keeps isolated test jobs private, binds them to revisions and deletes their history with the snapshot", async () => {
  const { ctx, tenant, user, other, repository } = await fixture();
  const added = await ctx.coding.propose(
    tenant.id,
    user.id,
    repository.id,
    1,
    "Add verification",
    [
      {
        path: "src/math.test.ts",
        beforeSha: null,
        content: `import {test,assert} from 'nexus:test'; import {add} from './math.js'; test('addition',()=>assert.equal(add(2,3),5));`,
      },
    ],
  );
  await ctx.coding.decide(tenant.id, user.id, repository.id, added.id, true);
  await expect(
    ctx.coding.requestTests(tenant.id, other.id, repository.id, {
      revision: 2,
      entries: ["src/math.test.ts"],
    }),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.coding.requestTests(tenant.id, user.id, repository.id, {
      revision: 1,
      entries: ["src/math.test.ts"],
    }),
  ).rejects.toThrow(/changed/);
  const job = await ctx.coding.requestTests(tenant.id, user.id, repository.id, {
    revision: 2,
    entries: ["src/math.test.ts"],
  });
  expect(
    await ctx.jobs.list({ tenantId: tenant.id, privateUserId: other.id }),
  ).toEqual([]);
  await expect(
    ctx.coding.tests(tenant.id, other.id, repository.id),
  ).rejects.toThrow(/not found/);
  await expect(
    ctx.coding.requestTests(tenant.id, user.id, repository.id, {
      revision: 2,
      entries: ["src/math.test.ts"],
    }),
  ).rejects.toThrow(/already/);
  ctx.jobs.start(25);
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(job.id)).status).toBe("succeeded"),
    { timeout: 15000 },
  );
  expect((await ctx.jobs.require(job.id)).result).toMatchObject({
    passed: false,
    assertions: 1,
    revision: 2,
    stale: false,
  });
  expect(
    (await ctx.coding.tests(tenant.id, user.id, repository.id)).runs,
  ).toHaveLength(1);
  await expect(
    ctx.coding.clearTests(tenant.id, other.id, repository.id),
  ).rejects.toThrow(/not found/);
  const active = await ctx.coding.requestTests(
    tenant.id,
    user.id,
    repository.id,
    { revision: 2, entries: ["src/math.test.ts"] },
  );
  const deleted = await ctx.coding.clearTests(
    tenant.id,
    user.id,
    repository.id,
  );
  expect(deleted.deleted).toBe(1);
  expect(await ctx.jobs.require(active.id)).toBeTruthy();
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, "src/math.ts"))
      .content,
  ).toContain("a - b");
  await ctx.coding.remove(tenant.id, user.id, repository.id);
  await expect(ctx.jobs.require(job.id)).rejects.toThrow(/not found/);
});

it("uses real failing test feedback for one correction and preserves reviewed test entries", async () => {
  const { ctx, tenant, user, repository } = await fixture();
  const added = await ctx.coding.propose(
    tenant.id,
    user.id,
    repository.id,
    1,
    "Add verification",
    [
      {
        path: "src/math.test.ts",
        beforeSha: null,
        content: `import {test,assert} from 'nexus:test'; import {add} from './math.js'; test('addition',()=>assert.equal(add(2,3),5));`,
      },
    ],
  );
  await ctx.coding.decide(tenant.id, user.id, repository.id, added.id, true);
  vi.spyOn(ctx.chat, "chooseModel").mockResolvedValue({
    id: "test-model",
  } as any);
  const prepare = vi.spyOn(ctx.chat, "prepare").mockImplementation(
    async (input) =>
      ({
        lease: { release() {} },
        model: { name: "Test model" },
        params: { messages: input.history },
        droppedMessages: 0,
      }) as any,
  );
  const answer = vi.spyOn(inference, "complete");
  for (const expression of ["a*b", "a+b"])
    answer.mockResolvedValueOnce({
      content: JSON.stringify({
        edits: [
          {
            path: "src/math.ts",
            content: `export const add=(a:number,b:number)=>${expression};`,
          },
        ],
      }),
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
    } as any);
  await expect(
    ctx.coding.request(tenant.id, user.id, repository.id, {
      instruction: "Fix addition",
      paths: ["src/math.ts", "src/math.test.ts"],
      testEntries: ["src/math.test.ts"],
    }),
  ).rejects.toThrow(/unchanged/);
  const job = await ctx.coding.request(tenant.id, user.id, repository.id, {
    instruction: "Fix addition",
    paths: ["src/math.ts"],
    testEntries: ["src/math.test.ts"],
  });
  ctx.jobs.start(25);
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(job.id)).status).toBe("succeeded"),
    { timeout: 15000 },
  );
  expect(answer).toHaveBeenCalledTimes(2);
  expect(prepare.mock.calls[1]![0].query).toContain("Expected 6 to equal 5");
  expect((await ctx.jobs.require(job.id)).result).toMatchObject({
    attempts: 2,
    verification: { passed: true, assertions: 1 },
  });
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, "src/math.ts"))
      .content,
  ).toContain("a - b");
});

it("does not run expired coding tasks or exceed the two-attempt recovery budget", async () => {
  const { ctx, tenant, user, repository } = await fixture();
  vi.spyOn(ctx.chat, "chooseModel").mockResolvedValue({
    id: "test-model",
  } as any);
  const prepare = vi.spyOn(ctx.chat, "prepare");
  const expired = await ctx.coding.request(tenant.id, user.id, repository.id, {
    instruction: "Fix addition",
    paths: ["src/math.ts"],
  });
  await ctx.db.run("UPDATE jobs SET created_at=? WHERE id=?", [
    new Date(Date.now() - 200000).toISOString(),
    expired.id,
  ]);
  ctx.jobs.start(25);
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(expired.id)).status).toBe("failed"),
    { timeout: 5000 },
  );
  expect((await ctx.jobs.require(expired.id)).error).toContain("deadline");
  const exhausted = await ctx.coding.request(
    tenant.id,
    user.id,
    repository.id,
    { instruction: "Fix addition", paths: ["src/math.ts"] },
  );
  await ctx.db.run(
    "UPDATE jobs SET payload=jsonb_set(payload::jsonb,'{codingAttempts}','2'::jsonb)::text WHERE id=?",
    [exhausted.id],
  );
  await vi.waitFor(
    async () =>
      expect((await ctx.jobs.require(exhausted.id)).status).toBe("failed"),
    { timeout: 5000 },
  );
  expect((await ctx.jobs.require(exhausted.id)).error).toContain(
    "two generation attempts",
  );
  expect(prepare).not.toHaveBeenCalled();
});

it("keeps read-only coding conversations on their owner and thread, without creating edits", async () => {
  const { ctx, tenant, user, other, repository } = await fixture();
  vi.spyOn(ctx.chat, "chooseModel").mockResolvedValue({ id: "model" } as any);
  const prepare = vi
    .spyOn(ctx.chat, "prepare")
    .mockImplementation(
      async (input) =>
        ({
          lease: { release() {} },
          model: { name: "test" },
          params: { messages: input.history },
          droppedMessages: 0,
        }) as any,
    );
  const answer = vi
    .spyOn(inference, "complete")
    .mockResolvedValue({
      content: "Inspect the subtract operator in math.ts.",
      usage: { prompt_tokens: 10, completion_tokens: 9, total_tokens: 19 },
    } as any);
  ctx.jobs.start(25);
  const base = {
    threadId: "math-thread",
    paths: ["src/math.ts"],
    instruction: "Explain what add does",
    mode: "ask",
  };
  const submit = async (fields: object) => {
    const job = await ctx.coding.request(tenant.id, user.id, repository.id, {
      ...base,
      ...fields,
    });
    await vi.waitFor(
      async () =>
        expect((await ctx.jobs.require(job.id)).status).toBe("succeeded"),
      { timeout: 5000 },
    );
  };
  await submit({});
  expect(answer.mock.calls[0]?.[1].responseFormat).toBeUndefined();
  await submit({ mode: "plan", instruction: "Plan a repair for that" });
  expect(prepare.mock.calls[1]?.[0].query).toContain("Inspect the subtract");
  await submit({ threadId: "other-thread" });
  expect(prepare.mock.calls[2]?.[0].query).not.toContain(
    "Inspect the subtract",
  );
  const research = vi.fn(async () => [
    { title: "React", url: "https://react.dev/", excerpt: "Example excerpt" },
  ]);
  ctx.coding.connectResearch(research);
  await submit({
    web: true,
    instruction: "Use the latest React docs for our private WidgetAlpha",
  });
  expect(research).toHaveBeenCalledWith(
    tenant.id,
    user.id,
    "React latest official documentation",
    expect.any(AbortSignal),
  );
  expect(prepare.mock.calls[3]?.[0].query).toContain("Example excerpt");
  await submit({ web: false, instruction: "Check latest React docs offline" });
  expect(research).toHaveBeenCalledTimes(1);
  const rows = await ctx.coding.conversation(tenant.id, user.id, repository.id);
  expect(rows).toHaveLength(5);
  expect(rows[0]).toMatchObject({
    paths: ["src/math.ts"],
    result: { answer: "Inspect the subtract operator in math.ts." },
  });
  expect(JSON.stringify(rows)).not.toContain("return a - b");
  await expect(
    ctx.coding.conversation(tenant.id, other.id, repository.id),
  ).rejects.toThrow();
  await expect(
    ctx.coding.request(tenant.id, user.id, repository.id, {
      ...base,
      testEntries: ["test.ts"],
    }),
  ).rejects.toThrow("read-only");
  expect(
    (await ctx.coding.file(tenant.id, user.id, repository.id, "src/math.ts"))
      .content,
  ).toContain("a - b");
});
