import { it, expect } from "vitest";
import { testContext } from "../helpers";
import { library } from "../../apps/server/src/modules/evaluation/library";
import { partitions } from "../../apps/server/src/modules/learning/isolation";
import {
  fingerprint,
  spec,
} from "../../apps/server/src/modules/evolution/policy";
import { guardTraining } from "../../apps/server/src/modules/evaluation/contamination";
it("serializes owner decisions, checks sealed data isolation, and stops stale jobs", async () => {
  const env = await testContext(),
    { ctx } = env,
    { db, evolution: e } = ctx;
  try {
    await ctx.automation.stop();
    const t = (await ctx.tenants.create("Evolution")).id;
    const create = async (username: string, platformRole: "owner" | "admin") =>
      (
        await ctx.identity.createUser({
          username,
          displayName: username,
          password: "fake test password phrase",
          platformRole,
        })
      ).id;
    const u = await create("evolution", "owner"),
      other = await create("otherowner", "owner"),
      admin = await create("operating", "admin");
    await expect(e.board(t, admin)).rejects.toThrow(/owner/);
    await expect(
      e.configure(
        t,
        u,
        { mode: "automatic", automaticCategories: ["math"] },
        0,
        "missing consent",
      ),
    ).rejects.toThrow(/explicitly/);
    expect((await e.current(t, u)).settings.mode).toBe("manual");
    const race = await Promise.allSettled([
      e.configure(t, u, {}, 0, "a"),
      e.configure(t, u, {}, 0, "b"),
    ]);
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(
      db.run(
        "UPDATE evolution_policy SET reason='tampered' WHERE tenant_id=?",
        [t],
      ),
    ).rejects.toThrow(/immutable/i);
    const sample = library.find((i) => i.method === "normalized")!;
    const rows = ["mango", "pineapple", "apple", "pear"].map((id, i) => ({
      family: id,
      role: i < 1 ? "primary" : i < 2 ? "retention" : "shadow",
      item: {
        ...sample,
        id,
        prompt: "Identify the sealed fruit for " + id,
        expected: id,
        partition: "protected",
      },
    }));
    const panel = await e.seal(t, u, "Evaluation panel", "general", rows);
    const input = spec.parse({
      objective: "Measure retention",
      foundation: "A",
      challengers: [{ modelId: "B" }],
      panel: panel.id,
    });
    await expect(e.cases(t, other, input)).rejects.toThrow(/panel/);
    expect((await e.board(t, other)).panels).toEqual([]);
    await expect(
      guardTraining(db, t, [
        {
          prompt: "A sample",
          history: [{ content: rows[0]!.item.prompt }],
          response: "unknown",
        },
      ]),
    ).rejects.toThrow();
    expect((await partitions(db, t)).check(rows[1]!.item.prompt)).toBeTruthy();
    await expect(
      db.run("DELETE FROM evolution_panels WHERE id=?", [panel.id]),
    ).rejects.toThrow(/immutable/i);
    const plan = {
      spec: input,
      rules: (await e.current(t, u)).settings,
      arms: [],
    };
    const now = Date.now();
    await db.run(
      "INSERT INTO evolution_runs(id,tenant_id,user_id,slot,version,revision,plan,hash,state,at,updated) VALUES('isolated',?,?,'example',0,1,?::jsonb,?,'queued',?,?)",
      [t, u, JSON.stringify(plan), fingerprint(plan), now, now],
    );
    await expect(e.inspect(t, u, "isolated")).rejects.toThrow(/aggregate/);
    await expect(e.get(t, other, "isolated")).rejects.toThrow();
    await expect(
      db.run("UPDATE evolution_runs SET plan='{}'::jsonb WHERE id='isolated'"),
    ).rejects.toThrow(/frozen/i);
    await e.control(t, u, "isolated", "pause");
    await e.control(t, u, "isolated", "cancel");
    await expect(e.control(t, u, "isolated", "resume")).rejects.toThrow();
    await expect(e.activate(t, u, "isolated")).rejects.toThrow();
    await expect(
      e.review(t, u, "isolated", "approve", "invalid"),
    ).rejects.toThrow();
    const scheduled = await e.schedule(
      t,
      u,
      { cadence: "training", comparison: input },
      now,
    );
    await e.due(now + 60000);
    const first = await db.get<{ note: string; due: number }>(
      "SELECT * FROM evolution_schedules WHERE id=?",
      [scheduled.id],
    );
    expect(first?.note).toContain("Waiting");
    await e.due(now + 100000);
    expect(
      (
        await db.get<{ due: number }>(
          "SELECT due FROM evolution_schedules WHERE id=?",
          [scheduled.id],
        )
      )?.due,
    ).toBe(first?.due);
    expect((await e.board(t, u)).runs).toHaveLength(1);
  } finally {
    await env.cleanup();
  }
}, 30000);
