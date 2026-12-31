import { it, expect } from "vitest";
import { testDatabase } from "../database";
import { testContext } from "../helpers";
import { schemaMigrations } from "../../apps/server/src/modules/db";
import {
  digest,
  parsePack,
  suite,
} from "../../apps/server/src/modules/evaluation/definition";
import {
  library,
  examples,
} from "../../apps/server/src/modules/evaluation/library";
import {
  select,
  protocol,
  type Measurement,
} from "../../apps/server/src/modules/evaluation/protocol";
import { verify } from "../../apps/server/src/modules/evaluation/verify";
import {
  summarize,
  paired,
} from "../../apps/server/src/modules/evaluation/statistics";
import { weaknesses } from "../../apps/server/src/modules/evaluation/weaknesses";
import { detector } from "../../apps/server/src/modules/evaluation/contamination";

it("migrates pg_019 in place and retains original evaluation rows", async () => {
  const { db } = await testDatabase(false);
  try {
    await db.migrate(schemaMigrations.filter((m) => m.id < "pg_020"));
    await db.exec(
      "INSERT INTO tenants(id,slug,name,created_at) VALUES ('t','legacy','Existing','2026'); INSERT INTO users(id,username,display_name,password_hash,created_at) VALUES ('u','user','User','disabled','2026'); INSERT INTO evaluation_suites(id,tenant_id,created_by,name,cases,sha256,created_at) VALUES ('s','t','u','Existing','[]','hash','2026'); INSERT INTO evaluation_runs(id,tenant_id,created_by,suite_id,targets,status,results,created_at,updated_at) VALUES ('r','t','u','s','[]','succeeded','[1]','2026','2026')",
    );
    const query =
      "SELECT r.id,r.status,r.results,s.cases,s.sha256,r.tenant_id,r.created_by FROM evaluation_runs r JOIN evaluation_suites s ON r.suite_id=s.id";
    const before = await db.all(query);
    expect(before.length).toBe(1);
    expect(await db.migrate(schemaMigrations)).toContain("pg_020_laboratory");
    expect(await db.all(query)).toEqual(before);
    expect(await db.get("SELECT lab_config FROM evaluation_runs")).toEqual({
      lab_config: null,
    });
  } finally {
    await db.close();
  }
});
it("replays partitions, profiles, schemas and hashes", () => {
  expect(new Set(library.map((x) => x.id)).size).toBe(1000);
  expect(new Set(library.map((x) => x.category + x.subcategory)).size).toBe(
    200,
  );
  expect(examples).toHaveLength(18);
  for (const d of new Set(library.map((c) => c.category))) {
    const items = library.filter((c) => c.category === d);
    expect(
      ["development", "validation", "protected"].map(
        (k) => items.filter((c) => c.partition === k).length,
      ),
    ).toEqual([60, 20, 20]);
    expect(
      ["beginner", "intermediate", "advanced", "expert"].map(
        (k) => items.filter((c) => c.difficulty === k).length,
      ),
    ).toEqual([25, 35, 25, 15]);
  }
  for (const [profile, count] of [
    ["quick", 20],
    ["standard", 100],
    ["comprehensive", 1000],
  ] as const) {
    const p = protocol.parse({
      profile,
      targets: [{ label: "Test", modelId: "test", mode: "raw" }],
    });
    expect(select(p)).toHaveLength(count);
    expect(digest(select(p))).toBe(digest(select(p)));
    expect(new Set(select(p).map((c) => c.category)).size).toBe(10);
    if (count < 1000)
      expect(select(p).some((c) => c.partition === "protected")).toBe(false);
  }
  expect(
    parsePack(examples.map((x) => JSON.stringify(x)).join("\n"), "jsonl"),
  ).toEqual(examples);
  expect(() => parsePack("[{}]", "json")).toThrow(/Invalid suite/);
  expect(() => suite.parse([library[0], library[0]])).toThrow();
});
it("checks independent scoring paths and separates failure from abstention", async () => {
  const c = library[0]!;
  expect(
    (await verify({ ...c, method: "exact", expected: "A" }, "A ")).score,
  ).toBe(0);
  expect((await verify({ ...c, expected: "YES" }, " Yes! ")).score).toBe(1);
  expect(
    (await verify({ ...c, method: "math", expected: "4/5" }, "0.80")).score,
  ).toBe(1);
  expect(
    (
      await verify(
        { ...c, method: "number", expected: "10", tolerance: 0.5 },
        "10.3",
      )
    ).score,
  ).toBe(1);
  expect((await verify({ ...c, method: "human" }, "sample")).score).toBeNull();
  expect(
    (
      await verify(
        { ...c, method: "uncertainty", expected: "UNKNOWN" },
        "unknown.",
      )
    ).outcome,
  ).toBe("appropriately_uncertain");
  expect(
    (
      await verify(
        { ...c, confidence: true },
        JSON.stringify({ answer: c.expected, confidence: 0.8 }),
      )
    ).evidence.confidence,
  ).toBe(0.8);
  expect(
    (
      await verify(
        { ...c, method: "steps", expected: '{"a":1,"b":2}' },
        '{"b":2}',
      )
    ).score,
  ).toBe(0.5);
  const citation = library.find((x) => x.method === "citation")!;
  expect(
    (await verify(citation, JSON.parse(citation.expected).answer + " [fake]"))
      .score,
  ).toBe(0.5);
  const sql = library.find((x) => x.method === "sql")!;
  expect((await verify(sql, "SELECT 1; DROP TABLE t")).score).toBe(0);
  expect((await verify(sql, "SELECT * FROM sqlite_master")).score).toBe(0);
  const prog = library.find((x) => x.method === "program")!;
  expect((await verify(prog, prog.expected)).score).toBe(1);
  expect((await verify(prog, "function solve(){return 9999}")).score).toBe(0);
  const tool = library.find((x) => x.method === "tool")!;
  expect((await verify(tool, '{"tool":"nonexistent","args":[1]}')).score).toBe(
    0,
  );
  expect((await verify(tool, '{"tool":"sum","args":[5]}')).score).toBe(0);
  expect((await verify(tool, "", undefined, true)).outcome).toBe("incomplete");
});
it("computes bounded family intervals, matched changes and retry denominators on synthetic unit inputs", () => {
  // One independently weighted scenario per family, regardless of source pack ordering.
  const cases = library.filter((c) => c.id.endsWith("-1"));
  expect(cases).toHaveLength(200);
  const rows = cases.map(
    (_, index) =>
      ({
        target: 0,
        attempt: 1,
        index,
        trial: 0,
        seed: 42,
        score: 0,
        latencyMs: index + 1,
        outcome: "incorrect",
        evidence: {},
        trace: {},
      }) as Measurement,
  );
  const good = rows.map((m) => ({ ...m, score: 1, outcome: "correct" }));
  expect(paired(cases, rows, cases, good, true).decision).toBe(
    "Measured improvement",
  );
  expect(paired(cases, good, cases, rows, true).decision).toBe(
    "Measured regression",
  );
  expect(paired(cases, rows, cases, rows, true).decision).toBe(
    "No meaningful detected difference",
  );
  expect(paired(cases, rows, cases, good, false).decision).toBe(
    "Insufficient evidence",
  );
  expect(paired(cases, rows, cases, good.slice(1), true).decision).toBe(
    "Insufficient evidence",
  );
  expect(
    paired(
      cases,
      rows,
      cases.map((c) => ({ ...c, version: 2 })),
      good,
      true,
    ).n,
  ).toBe(0);
  const s = summarize(cases, [
    ...rows,
    { ...good[0]!, attempt: 2 },
    { ...rows[1]!, attempt: 2, outcome: "timeout", score: null },
  ]);
  expect(s.n).toBe(199);
  expect(s.first).toBe(0);
  expect(s.recovered).toBe(0.5);
  expect(s.accuracy).toBeCloseTo(1 / 199);
  expect(s.p95).toBe(190);
  expect(s.timeout).toBe(0.005);
  expect(s.ci![1]).toBeCloseTo(1 / 199 + Math.sqrt(Math.log(40) / 398));
  const repeated = summarize(cases, [
    ...rows,
    ...rows.map((m) => ({ ...m, trial: 1, seed: 43 })),
  ]);
  expect(repeated.ci).toEqual(summarize(cases, rows).ci);
  expect(weaknesses(cases, rows)[0]!.priority).toBeGreaterThan(0);
});
it("isolates owner-scoped protected history, rejects exact and near contamination in Training Center", async () => {
  const env = await testContext();
  try {
    const { ctx } = env,
      lab = ctx.evaluation.lab;
    const t = (await ctx.tenants.create("Lab tests")).id;
    const u = (
      await ctx.identity.createUser({
        username: "labtests",
        password: "temporary laboratory password",
        displayName: "Lab",
        platformRole: "owner",
      })
    ).id;
    const other = (
      await ctx.identity.createUser({
        username: "secondadmin",
        password: "another laboratory password",
        displayName: "Admin",
        platformRole: "owner",
      })
    ).id;
    const held = {
      ...library[0]!,
      id: "held",
      prompt:
        "Measure the number of yellow tickets purchased by the northern depot across all five sales categories. Respond with the exact number alone.",
      expected:
        "Long distinctive response from the authorized control document",
      partition: "protected" as const,
    };
    const p = await lab.savePack(t, u, {
      name: "Initial",
      format: "json",
      text: JSON.stringify([held]),
    });
    await expect(lab.exportPack(t, other, p.id)).rejects.toThrow();
    await expect(lab.exportPack(t, "nobody", "core")).rejects.toThrow();
    const updated = await lab.savePack(t, u, {
      previous: p.id,
      name: "Changed",
      format: "jsonl",
      text: JSON.stringify({ ...held, expected: "changed", archived: true }),
    });
    expect((await lab.exportPack(t, u, p.id))[0]).toEqual(held);
    expect((await lab.exportPack(t, u, updated.id))[0]!.version).toBe(2);
    expect(await ctx.evaluation.suites(t, u)).toHaveLength(0);
    const check = detector([held]);
    expect(check(held.expected)).toBe(true);
    expect(check(held.prompt.replace("yellow", "green"))).toBe(true);
    expect(check("yellow tickets")).toBe(false);
    for (const prompt of [
      held.prompt,
      held.prompt.replace("yellow", "green"),
      held.expected,
      library.find((c) => c.partition === "protected")!.prompt,
    ]) {
      const input = Array.from({ length: 6 }, (_, i) =>
        JSON.stringify({
          prompt: i ? "Another ordinary prompt " + i : prompt,
          response: "Verified response",
        }),
      ).join("\n");
      await expect(
        ctx.training.addDataset(t, other, "Dataset", input, true),
      ).rejects.toThrow(/protected laboratory/);
    }
  } finally {
    await env.cleanup();
  }
});
