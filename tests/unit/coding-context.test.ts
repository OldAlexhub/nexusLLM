import { afterEach, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { testContext } from "../helpers";
import { parseRepository } from "../../apps/server/src/modules/coding/parser";
import {
  dependencies,
  selectRepositoryContext,
} from "../../apps/server/src/modules/coding/context";
import { newId, nowIso } from "../../apps/server/src/modules/shared";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});

it("finds symbols, dependencies and affected tests across the snapshot without executing source", async () => {
  const { files } = await parseRepository({
    files: [
      {
        path: "src/math.ts",
        content: "export function add(a:number,b:number){return a-b;}",
      },
      { path: "src/index.ts", content: "export {add} from './math.js';" },
      {
        path: "test/math.test.ts",
        content:
          "import {add} from '../src/math.js'; throw new Error('not executed'); add(2,3);",
      },
      { path: "docs/other.md", content: "Unrelated deployment instructions." },
    ],
  });
  const selection = selectRepositoryContext(
    files,
    "Fix add to return the sum",
    ["src/math.ts"],
  );
  expect(selection.scannedFiles).toBe(4);
  expect(selection.selected.map((file) => file.path)).toEqual(
    expect.arrayContaining([
      "src/math.ts",
      "src/index.ts",
      "test/math.test.ts",
    ]),
  );
  expect(selection.selected).toHaveLength(3);
  expect(
    selection.selected.find((file) => file.path === "test/math.test.ts")?.test,
  ).toBe(true);
  expect(selection.selected.some((file) => file.path === "docs/other.md")).toBe(
    false,
  );
});

it("keeps complete files inside the context budget and reports unresolved imports without guessing aliases", async () => {
  const { files } = await parseRepository({
    files: [
      {
        path: "src/main.ts",
        content:
          "import './missing.js'; import '@app/model'; export const user=1;",
      },
      { path: "src/large.ts", content: "// user data\n".repeat(1000) },
      { path: "src/small.ts", content: "export const user=2;" },
    ],
  });
  const result = selectRepositoryContext(
    files,
    "Update user data",
    ["src/main.ts"],
    200,
  );
  expect(result.sourceCharacters).toBeLessThanOrEqual(200);
  expect(result.selected.map((file) => file.path)).not.toContain(
    "src/large.ts",
  );
  expect(result.omitted).toContainEqual({
    path: "src/large.ts",
    reason: "Complete file exceeds the remaining context budget",
  });
  expect(result.unresolvedImports).toEqual([
    { path: "src/main.ts", specifier: "./missing.js" },
  ]);
  expect(
    selectRepositoryContext(files, "nothing matches xyzzy", [], 200).selected,
  ).toHaveLength(0);
  expect(
    dependencies(
      {
        path: "src/a.ts",
        imports: ["./thing.mjs", "./legacy.cjs", "./view.js"],
      },
      new Set(["src/thing.mts", "src/legacy.cts", "src/view.tsx"]),
    ).map((edge) => edge.path),
  ).toEqual(["src/thing.mts", "src/legacy.cts", "src/view.tsx"]);
});

it("scopes context to its owner, respects model memory/context bounds and fences changed review revisions", async () => {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Context tests");
  const user = await ctx.identity.createUser({
    username: "context-owner",
    displayName: "Owner",
    password: "correct horse context",
    platformRole: "owner",
  });
  const other = await ctx.identity.createUser({
    username: "context-other",
    displayName: "Other",
    password: "correct horse other",
    platformRole: "owner",
  });
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Source", nowIso(), nowIso()],
  );
  const zip = Buffer.from(
    zipSync({
      "math.ts": strToU8("export const add=(a:number,b:number)=>a-b;"),
      "math.test.ts": strToU8("import {add} from './math.js'; add(2,3);"),
    }),
  );
  const repository = await ctx.coding.importZip(
    tenant.id,
    user.id,
    project,
    "source.zip",
    zip,
  );
  vi.spyOn(ctx.chat, "chooseModel").mockResolvedValue({
    id: "model",
    kind: "chat",
  } as any);
  const preview = vi.spyOn(ctx.engine.pool, "preview").mockResolvedValue({
    fits: true,
    reason: null,
    plan: { ctxPerSlot: 4096 },
  } as any);
  const input = { instruction: "Fix add to return a sum", paths: ["math.ts"] };
  await expect(
    ctx.coding.context(tenant.id, other.id, repository.id, input),
  ).rejects.toThrow(/not found/);
  const selected = await ctx.coding.context(
    tenant.id,
    user.id,
    repository.id,
    input,
  );
  expect(selected.selected).toHaveLength(2);
  expect(selected.maxSourceCharacters).toBeLessThan(2000);
  preview.mockResolvedValue({
    fits: false,
    reason: "Not enough memory",
    plan: null,
  });
  await expect(
    ctx.coding.context(tenant.id, user.id, repository.id, input),
  ).rejects.toThrow(/Not enough memory/);
  await ctx.coding.importZip(tenant.id, user.id, project, "new.zip", zip);
  await expect(
    ctx.coding.request(tenant.id, user.id, repository.id, {
      ...input,
      revision: selected.revision,
    }),
  ).rejects.toThrow(/reviewed source context changed/);
  expect(
    await ctx.jobs.list({ tenantId: tenant.id, privateUserId: user.id }),
  ).toHaveLength(0);
});
