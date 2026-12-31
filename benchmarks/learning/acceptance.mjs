import assert from "node:assert/strict";
import { writeFileSync, readFileSync } from "node:fs";
import { setup } from "./fixture.mjs";
import { transit } from "../tasks/fixture.mjs";
import {
  diagnose,
  hash,
} from "../../apps/server/src/modules/learning/diagnosis.ts";
import { replay } from "../../apps/server/src/modules/learning/replay.ts";
import { partitions } from "../../apps/server/src/modules/learning/isolation.ts";
import {
  decision,
  inspect,
  exportPool,
} from "../../apps/server/src/modules/learning/review.ts";
import { checkTransit } from "../../apps/server/src/modules/automation/measure.ts";
import { schemaMigrations } from "../../apps/server/src/modules/db/index.ts";
const f = await setup(),
  { db, s, p, pair, message, t, u, l, c, ctx } = f;
const rows = [],
  start = Date.now();
const run = async (id, name, fn) => {
  const began = Date.now();
  try {
    const result = await fn();
    rows.push({ id, name, ok: true, ms: Date.now() - began, ...result });
    console.log(id, "PASS", result);
  } catch (e) {
    console.error(
      id,
      "FAIL",
      e.message?.slice(0, 190),
      e.stack?.split("\n")[1],
    );
    rows.push({ id, name, ok: false });
    process.exitCode = 1;
  }
};
const processEvents = async () => {
  await l.drain(200);
  assert.equal(
    (
      await db.get(
        "SELECT count(*) n FROM learning_events WHERE state<>'processed'",
      )
    ).n,
    0,
  );
};
const evidence = async (response) =>
  db.all(
    "SELECT e.*,c.status candidate FROM experiences e LEFT JOIN learning_candidates c ON c.experience_id=e.id WHERE response_id=? ORDER BY e.id",
    [response],
  );
const event = async (key, data) => {
  const r = await db.get(
    "INSERT INTO learning_events(tenant_id,user_id,scope,ref,kind,next_at,state) VALUES(?,?,'',?,'offline',NULL,'processed') RETURNING *",
    [t, u, key],
  );
  await l.save(r, { data, key: hash(key) }, p, false);
};
try {
  await run(1, "Verified percentage correction", async () => {
    const x = await pair(
      "13% of 450",
      "65",
      "That is incorrect. The correct answer is 58.5",
    );
    await processEvents();
    const [a, b] = await evidence(x.response);
    assert.equal(a.outcome, "failure");
    assert.equal(b.parent_id, a.id);
    assert.equal(b.candidate, "pending review");
    assert.equal(a.analysis.diagnosis.primary, "mathematics");
    assert.ok((await l.analyze(s)).profiles.find((y) => y.failed === 1));
    return { status: b.evidence.status, evidence: b.analysis.quality.evidence };
  });
  await run(2, "Reject mistaken correction", async () => {
    const x = await pair("127 + 3", "130", "The correct answer is 139");
    await processEvents();
    const [a, b] = await evidence(x.response);
    assert.equal(a.outcome, "verified");
    assert.equal(b.evidence.status, "incorrect");
    assert.equal(b.candidate, null);
  });
  await run(3, "Recurring failure", async () => {
    for (let i = 0; i < 15; i++)
      await pair(20 + i + "% of 500", String((20 + i) * 5 + (i < 8 ? 1 : 0)));
    await processEvents();
    const x = (await l.analyze(s)).weaknesses.find(
      (x) => x.capability === "percentage",
    );
    assert.ok(x.supported);
    assert.equal(x.n, 16);
    return { n: x.n, failures: x.failed, interval: x.ci };
  });
  await run(4, "Isolated failure", async () => {
    await event("single", {
      domain: "language",
      capability: "dialect",
      method: "reference",
      outcome: "failure",
      fault: "dialect",
    });
    const x = (await l.analyze(s)).weaknesses.find(
      (y) => y.capability === "dialect",
    );
    assert.equal(x.state, "insufficient evidence");
  });
  await run(5, "Wrong source", async () => {
    const a = "Signed 2026 contract. Rate 17.",
      b = "Superseded. Rate 13.";
    const x = await replay(
      {
        context: a,
        partition: "development",
        category: "contracts",
        subcategory: "rate",
        method: "exact",
        expected: "17",
        timeoutMs: 500,
      },
      "13",
      b,
      [a, b],
      false,
    );
    assert.equal(x.diagnosis.primary, "retrieval");
    assert.deepEqual(x.diagnosis.actions, ["knowledge retrieval"]);
    await event("rates", x.evidence);
    return { action: x.diagnosis.actions[0] };
  });
  await run(6, "Controlled reasoning replay", async () => {
    for (let i = 0; i < 10; i++) {
      const context = "Ferry " + i + " belongs to A. All A are B.";
      const x = await replay(
        {
          context,
          partition: "development",
          category: "reasoning",
          subcategory: "entailment",
          method: "exact",
          expected: "B",
          timeoutMs: 500,
        },
        "C",
        context,
        [context],
        true,
      );
      await event("case" + i, {
        ...x.evidence,
        model: "controlled",
        severity: 5,
      });
    }
    const x = (await l.analyze(s)).weaknesses.find(
      (y) => y.capability === "entailment",
    );
    assert.ok(x.modelGap);
    return { controlled: x.controlled };
  });
  await run(7, "Controlled model resource timeout", async () => {
    const previous = ctx.engine.budget.bind(ctx.engine);
    let reason;
    try {
      ctx.engine.budget = async () => ({ ...(await previous()), ramBytes: 0 });
      await assert.rejects(
        async () => {
          const signal = AbortSignal.timeout(45);
          while (!(await ctx.engine.budget()).ramBytes) {
            if (signal.aborted) throw Error("memory exhaustion timeout");
            await new Promise((r) => setTimeout(r, 10));
          }
        },
        (e) => {
          reason = e.message;
          return reason.includes("timeout");
        },
      );
    } finally {
      ctx.engine.budget = previous;
    }
    const data = {
      domain: "inference",
      capability: "admission",
      method: "zero budget",
      outcome: "failure",
      fault: reason,
    };
    await event("timeout", data);
    const result = diagnose(data);
    assert.equal(result.primary, "infrastructure");
    return { causes: result.causes.length };
  });
  await run(8, "Repeated checked analytical workflow", async () => {
    for (let i = 0; i < 7; i++) {
      const file = await f.add(
        "transit" + i + ".csv",
        transit.replace("490,", 490 + i + ","),
      );
      const x = await f.create({ ...f.spec, files: [file] });
      await f.until(x.id);
    }

    await processEvents();
    const x = (await l.analyze(s)).strategies.find(
      (y) => y.capability === "analysis",
    );
    assert.ok(x);
    return { success: x.accuracy, n: x.n };
  });
  await run(9, "Personal preference via Phase 4", async () => {
    const thread = await ctx.chat.createConversation(t, u, {});
    let saved;
    for await (const e of ctx.chat.studioSend({
      tenantId: t,
      userId: u,
      conversationId: thread.id,
      content:
        "Remember that my preferred programming language for statistical analysis is R.",
      temporary: false,
      agentConfig: null,
      signal: AbortSignal.timeout(10000),
    }))
      if (e.event === "memory") saved = e.data.id;
    assert.ok(saved);
    await processEvents();
    assert.equal(
      (
        await db.get(
          "SELECT count(*) n FROM learning_candidates c JOIN experiences e ON c.experience_id=e.id JOIN learning_events v ON e.event_id=v.id WHERE v.conversation_id=?",
          [thread.id],
        )
      ).n,
      0,
    );
  });
  await run(10, "Restricted content", async () => {
    const x = await pair(
      "Synthetic password=FAKE_PRIVATE_MARKER and medical notes",
      "17",
      "wrong",
    );
    await processEvents();
    assert.equal((await evidence(x.response)).length, 0);
    assert.equal(
      (
        await db.get(
          "SELECT count(*) n FROM experiences WHERE evidence::text LIKE '%FAKE_PRIVATE_MARKER%'",
        )
      ).n,
      0,
    );
  });
  await run(11, "Different project permissions", async () => {
    for (const project of ["alpha", "beta"]) {
      await db.run(
        "INSERT INTO projects(id,tenant_id,user_id,name,created_at,updated_at) VALUES(?,?,?,?,now()::text,now()::text)",
        [project, t, u, project],
      );
      const thread = await ctx.chat.createConversation(t, u, {});
      await db.run("UPDATE conversations SET project_id=? WHERE id=?", [
        project,
        thread.id,
      ]);
      await l.configure([t, u, project], {
        ...p,
        enabled: project === "alpha",
      });
      const x = await pair(
        "457 + 1",
        "1",
        "The correct answer is 458",
        thread.id,
      );
      await processEvents();
      const list = await evidence(x.response);
      assert.equal(list.length, project === "alpha" ? 2 : 0);
      if (list.length) {
        assert.equal(list[1].scope, project);
        await assert.rejects(inspect(l, s, list[1].id));
        await assert.rejects(inspect(l, [t, u, "beta"], list[1].id));
      }
    }
  });
  await run(12, "Temporary conversation", async () => {
    const thread = await ctx.chat.createConversation(t, u, {});
    await db.run("UPDATE conversations SET temporary=true WHERE id=?", [
      thread.id,
    ]);
    await pair("157+22", "2", "Correct answer 179", thread.id);
    assert.equal(
      (
        await db.get(
          "SELECT count(*) n FROM learning_events WHERE conversation_id=?",
          [thread.id],
        )
      ).n,
      0,
    );
  });
  await run(13, "Repeated corrections", async () => {
    const outcomes = [];
    for (let i = 0; i < 4; i++) {
      const x = await pair("679 + 4", "672", "The correct answer is 683");
      await processEvents();
      outcomes.push((await evidence(x.response))[1].candidate);
    }
    assert.deepEqual(outcomes, [
      "pending review",
      "duplicate",
      "duplicate",
      "duplicate",
    ]);
    return { occurrences: 4, unique: 1 };
  });
  await run(14, "Protected exact and paraphrased prompt", async () => {
    const data = [
      {
        id: "fictional-final",
        partition: "protected",
        context: "",
        expected: "843",
        prompt: "827 + 16",
        provenance: "toy-final",
      },
      {
        id: "fictional-validation",
        partition: "validation",
        context: "",
        expected: "five silver ships",
        prompt: "Return the count of silver ferries scheduled last Tuesday",
        provenance: "toy-val",
      },
    ];
    await db.run(
      "INSERT INTO evaluation_suites(id,tenant_id,created_by,name,cases,sha256,created_at,lab_pack,revision) VALUES('toy',?,?,'test',?,?,now()::text,'toy',1)",
      [t, u, JSON.stringify(data), hash(JSON.stringify(data))],
    );
    const g = await partitions(db, t);
    assert.equal(g.check("827 + 16"), "exact");
    assert.ok(
      g.check("Give the count of silver ferries scheduled last Tuesday"),
    );
    const x = await pair("827 + 16", "833", "Correct answer 843");
    await processEvents();
    assert.equal((await evidence(x.response))[1].candidate, "quarantine");
    await assert.rejects(
      decision(l, s, (await evidence(x.response))[1].id, "approve"),
    );
  });
  await run(15, "Prioritized objectives", async () => {
    const { curriculum } = await l.analyze(s);
    assert.ok(curriculum.length >= 2);
    assert.ok(
      curriculum.every((x, i) => !i || curriculum[i - 1].score >= x.score),
    );
    assert.ok(
      curriculum.every(
        (x) => x.exercises.length && x.method && x.target > x.baseline,
      ),
    );
    writeFileSync(
      "benchmarks/results/learning-curriculum.json",
      JSON.stringify(curriculum, null, 2),
    );
    return { goals: curriculum.length };
  });
  await run(16, "Egyptian Arabic", async () => {
    const x = await pair("احسب ٨٢ + ١٤", "٩٠", "الحسبة دي غلط، الصح ٩٦");
    await processEvents();
    const [a, b] = await evidence(x.response);
    assert.equal(b.parent_id, a.id);
    assert.equal(b.language, "ar-EG");
    assert.equal(b.evidence.status, "independently verified");
    assert.equal(b.candidate, "pending review");
  });
  await run(17, "Corrupt one analytical step", async () => {
    const original = ctx.assignments.perform.bind(ctx.assignments);
    let injected = false;
    ctx.assignments.perform = async (...args) => {
      const value = await original(...args);
      if (args[2].tool === "analysis") {
        injected = true;
        value.rows[1][9] = 999;
        checkTransit(value.rows);
      }
      return value;
    };
    try {
      const x = await f.create({ ...f.spec, retries: 0 });
      await f.until(x.id, (status) =>
        ["failed", "partially completed"].includes(status.status),
      );
      assert.ok(injected);
      await processEvents();
      const y = await db.get(
        "SELECT evidence FROM experiences JOIN learning_events ON learning_events.id=event_id WHERE task_id=?",
        [x.id],
      );
      assert.equal(y.evidence.operation, "analysis");
      assert.ok(y.evidence.references.checks.includes("input-0"));
      return { operation: y.evidence.operation };
    } finally {
      ctx.assignments.perform = original;
    }
  });
  await run(18, "Deletion and derived records", async () => {
    const x = await pair("747 + 38", "784", "The correct answer is 785");
    await processEvents();
    const [a, b] = await evidence(x.response);
    await db.transaction(() => decision(l, s, b.id, "approve"));
    assert.equal(
      (await db.transaction(() => exportPool(l, s, "personal"))).records.length,
      1,
    );
    await l.analyze(s);
    await db.transaction(() => decision(l, s, a.id, "delete"));
    assert.equal((await evidence(x.response)).length, 0);
    await assert.rejects(exportPool(l, s, "personal"));
    assert.equal(
      (await db.get("SELECT count(*) n FROM learning_reports WHERE scope=''"))
        .n,
      0,
    );
    assert.equal(
      (
        await db.get(
          "SELECT count(*) n FROM learning_reviews WHERE experience_id=?",
          [b.id],
        )
      ).n,
      0,
    );
  });
  await run(19, "Nightly tick and duplicate suppression", async () => {
    const now = Date.now(),
      clock = {
        hourly: now,
        nightly: now,
        weekly: now + 86400000,
        monthly: now + 86400000,
      };
    await db.run(
      "UPDATE learning_settings SET due=?,clock=?::jsonb WHERE scope=''",
      [now, JSON.stringify(clock)],
    );
    const results = await Promise.all([
      l.analyze(s, "", now, true),
      l.analyze(s, "", now, true),
    ]);
    const active = results.filter(Boolean);
    assert.equal(active.length, 1);
    assert.equal(active[0].cycle, "nightly");
    assert.ok(active[0].curriculum.length);
    assert.ok((await l.briefing(t, u)).active);
    assert.equal(await l.drain(), 0);
  });
  await run(20, "Reference to the independent local model run", async () => {
    const live = JSON.parse(
      readFileSync("benchmarks/results/learning-live.json", "utf8"),
    );
    assert.ok(
      live.curriculum.length && live.candidates.length && live.weakness.n >= 6,
    );
    assert.equal(live.trainingRuns, 0);
    assert.equal((await db.get("SELECT count(*) n FROM training_runs")).n, 0);
    return { model: live.name, n: live.weakness.n };
  });
  await db.exec(readFileSync("scripts/rollback-phase10.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase9.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase8.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase7.sql", "utf8"));
  await db.exec(readFileSync("scripts/rollback-phase6.sql", "utf8"));
  const migrations = await db.migrate(schemaMigrations);
  assert.deepEqual(migrations, ["pg_024_learning", "pg_025_academy","pg_026_continuous","pg_027_evolution","pg_028_lifecycle"]);
  assert.ok(await db.get("SELECT id FROM conversations WHERE id=?", [c]));
  writeFileSync(
    "benchmarks/results/learning-acceptance.json",
    JSON.stringify({ ms: Date.now() - start, rows, migrations }, null, 2),
  );
} finally {
  await f.env.cleanup();
}
