// Controlled software fixture only. Never use fabricated scores as intelligence evidence.
import { fork } from "node:child_process";
import { once } from "node:events";
import { lab } from "../training/lab.mjs";
import { Evolution } from "../../apps/server/src/modules/evolution/index.ts";
import {
  bucket,
  fingerprint as hash,
} from "../../apps/server/src/modules/evolution/policy.ts";
import { complete } from "../../apps/server/src/modules/chat/inference.ts";
import { guardTraining } from "../../apps/server/src/modules/evaluation/contamination.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const f = await lab();
const { ctx, t, u, training, base, db } = f;
const out = {
  syntheticScores: true,
  realInferenceProbes: true,
  isolated: true,
  checks: [],
};
const check = (label) => {
  out.checks.push(label);
  console.log(label);
};
try {
  const z = process.argv.includes("--lifecycle") ? JSON.parse(fs.readFileSync("benchmarks/results/phase10-golden.json","utf8")) : JSON.parse(
    fs.readFileSync("benchmarks/results/phase9-competition.json", "utf8"),
  ).cycle;
  const row = z.training;
  if(process.argv.includes("--lifecycle")) out.source={run:z.run,adapter:row.id,sha:row.sha,competition:z.link.competition};
  const dataset = await training.addDataset(
    t,
    u,
    "Synthetic software fixture",
    z.examples.map((r) => JSON.stringify(r)).join("\n"),
    true,
  );
  assert.equal(
    (
      await db.get("SELECT sha256 FROM training_datasets WHERE id=?", [
        dataset.id,
      ])
    ).sha256,
    row.metrics.datasetSha256,
  );
  const src = fs.globSync(".nxllm-dev/phase8-lab/training/*/runs/" + row.id).find(p=>fs.existsSync(join(p,"checkpoint.json")));
  assert(src,"The original local training artifact is required");
  const folder = training.privatePath(t, "runs", row.id);
  fs.mkdirSync(folder, { recursive: true });
  const file = join(folder, "adapter.gguf");
  fs.copyFileSync(join(src, "adapter.gguf"), file);
  const now = new Date().toISOString();
  await db.run(
    "INSERT INTO training_runs(id,tenant_id,created_by,dataset_id,base_model_id,name,configuration,storage_path,status,metrics,adapter_sha256,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'trained',?,?,?,?)",
    [
      row.id,
      t,
      u,
      dataset.id,
      base.id,
      "Controlled test copy",
      JSON.stringify(row.config),
      folder,
      JSON.stringify(row.metrics),
      row.sha,
      now,
      now,
    ],
  );
  let e, raw;
  function restart() {
    e = ctx.evolution = ctx.orchestrator.evolution = new Evolution(ctx);
    const real = (raw = e.observe.bind(e));
    e.observe = async (r, a, c, i, trial, signal) =>
      i < 0
        ? real(r, a, c, i, trial, signal)
        : {
            index: i,
            target: a,
            trial,
            latencyMs: 100,
            elapsedMs: 100,
            score: +!!(a || i >= 60),
            ramMB: 4000,
            answer: "SYNTHETIC",
            outcome: "software fixture",
          };
  }
  restart();
  await e.configure(
    t,
    u,
    {
      mode: "specialists",
      automaticCategories: ["coding"],
      minimum: 50,
      retention: 50,
      margin: 0.12,
      floor: 0.8,
      stages: [25, 100],
      events: 2,
      minutes: 0,
      qualityWindow: 5,
      badRate: 0.2,
      shadowMin: 2,
    },
    0,
    "Disposable validation only",
    true,
  );
  const awaitState = async (id, state) => {
    for (let i = 0; i < 1200; i++) {
      const r = await e.get(t, u, id);
      if (r.state === state) return r;
      if (!["running", "queued", "shadow"].includes(r.state))
        throw Error(
          JSON.stringify([
            r.state,
            r.error,
            (await ctx.jobs.get(r.job))?.error,
          ]),
        );
      await wait(100);
    }
    throw Error("Job deadline");
  };
  async function competition(category, automatic) {
    const cases = Array.from({ length: 204 }, (_, i) => {
      const id = hash(category + i).slice(0, 16);
      return {
        family: id,
        role: i < 100 ? "primary" : i < 200 ? "retention" : "shadow",
        item: {
          id,
          version: 1,
          category: i < 100 ? category : "retention",
          subcategory: "software",
          difficulty: "beginner",
          capabilities: ["software"],
          prompt: "Synthetic fixture identifier " + id,
          expected: "fixture-" + id,
          context: "",
          method: "exact",
          partition: "protected",
          scoring: "exact",
          timeoutMs: 10000,
          provenance: "test" + id,
          dependencies: [],
        },
      };
    });
    const panel = await e.seal(t, u, category, category, cases);
    await assert.rejects(
      guardTraining(db, t, [
        { prompt: cases[0].item.prompt, response: "test" },
      ]),
    );
    check("Training rejects protected " + category + " prompt");
    const { id } = await e.start(t, u, {
      objective: "SOFTWARE VALIDATION ONLY",
      category,
      mode: "specialist",
      foundation: base.id,
      challengers: [{ modelId: base.id, adapterId: row.id }],
      panel: panel.id,
    });
    const r = await awaitState(id, "qualified");
    assert.equal(r.report.recommendation, 1);
    await assert.rejects(e.inspect(t, u, id));
    await assert.rejects(e.start(t, u, r.plan.spec), /exposed/);
    await assert.rejects(e.activate(t, u, id));
    check(
      category +
        " qualified only in synthetic panel. No inspection, reuse or early activation",
    );
    if (automatic) await e.due(Date.now() + 60000);
    else await e.review(t, u, id, "shadow", "Isolated replay");
    for (
      let i = 0;
      i < 200 && (await e.get(t, u, id)).state === "qualified";
      i++
    )
      await wait(100);
    await awaitState(id, "ready");
    assert.equal((await e.samples(id)).length, 408);
    assert.equal(await e.slot(r.slot), undefined);
    check(category + " shadow replay left routing untouched");
    if (!automatic)
      await e.review(t, u, id, "approve", "Controlled disposable promotion");
    return r;
  }
  const math = await competition("math", false);
  // Independent liveness and non-interference drill on public development prompts.
  // These observations are excluded from the synthetic positive decision.
  const { development } =
    await import("../../apps/server/src/modules/evolution/policy.ts");
  const publicCases = development({
    ...math.plan.spec,
    category: "math",
    cases: 24,
  });
  const countMessages = async () =>
    Number(
      (await db.get("SELECT count(*) n FROM messages WHERE tenant_id=?", [t]))
        .n,
    );
  const startMessages = await countMessages();
  out.offlineReplay = [];
  for (const arm of [0, 1])
    for (const i of [13, 15]) {
      const v = await raw(
        math,
        arm,
        publicCases[i],
        i,
        0,
        AbortSignal.timeout(90000),
      );
      assert(v.score !== null && v.answer.trim());
      out.offlineReplay.push({
        case: publicCases[i].item.id,
        arm,
        answer: v.answer,
        score: v.score,
        outcome: v.outcome,
        latencyMs: v.latencyMs,
        ramMB: v.ramMB,
        toolMs: v.toolMs,
      });
    }
  assert.equal(await countMessages(), startMessages);
  assert.equal(await e.slot(math.slot), undefined);
  check(
    "Real offline replay used development prompts without writing chat or changing traffic",
  );
  out.comparison = math.report;
  await db.run("UPDATE users SET platform_role='admin' WHERE id=?", [u]);
  await assert.rejects(e.prepare(t, u, math.id), /owner/);
  await db.run("UPDATE users SET platform_role='owner' WHERE id=?", [u]);
  check("Revoked owner blocked");
  async function service(mode, expected) {
    const child = fork(new URL("./restart.mjs", import.meta.url), [], {
      execArgv: ["--import", "tsx"],
      windowsHide: true,
      timeout: 120000,
    });
    const exited = once(child, "exit");
    child.send({
      config: ctx.config,
      mode,
      t,
      u,
      run: math.id,
      slot: math.slot,
    });
    const [code] = await exited;
    assert.equal(code, expected);
    return child.pid;
  }
  await f.unload();
  const prior = await service("prepare", 75);
  assert.equal((await e.slot(math.slot)).state, "checking");
  check("Concurrent promotion serialized");
  await db.run("UPDATE evolution_slots SET since=since-121000 WHERE slot=?", [
    math.slot,
  ]);
  const next = await service("resume", 0);
  assert.notEqual(prior, next);
  out.recoveryProcess = { exitAtChecking: 75, freshProcess: true };
  const slot = await e.slot(math.slot);
  assert.equal(slot.state, "canary");
  check("Fresh service process recovered interrupted activation");
  const coding = await competition("coding", true);
  await e.due(Date.now() + 120000);
  for (
    let i = 0;
    i < 900 && (await e.slot(coding.slot))?.state !== "canary";
    i++
  )
    await wait(100);
  assert.equal((await e.slot(coding.slot))?.state, "canary");
  check("Authorized automatic coding canary");
  function conversation(s, inside, index = 0) {
    while (bucket(s, hash([t, u, "c" + index])) < 25 !== inside) index++;
    return "c" + index;
  }
  async function route(r, query, inside, manual = false, i = 0) {
    const signal = AbortSignal.timeout(90000),
      history = [{ role: "user", content: query }],
      conversationId = conversation(r.slot, inside, i);
    await db.run(
      "INSERT INTO conversations(id,tenant_id,user_id,title,profile,folder,created_at,updated_at) VALUES(?,?,?,'Fixture','balanced','',?,?) ON CONFLICT DO NOTHING",
      [conversationId, t, u, now, now],
    );
    const x = await ctx.orchestrator.open({
      tenantId: t,
      userId: u,
      query,
      signal,
      history,
      conversationId,
      ...(manual ? { pin: base.id, selection: true } : {}),
    });
    assert(x);
    const p = await x.prepare(
      {
        tenantId: t,
        userId: u,
        config: null,
        query,
        history,
        signal,
        maxTokens: 24,
        temperature: 0,
        memoryAccess: null,
      },
      (a) => ctx.chat.prepare(a),
    );
    try {
      assert.equal(
        x.ticket?.category,
        inside && !manual ? r.plan.spec.category : undefined,
        x.reason,
      );
      assert.equal(p.adapterId, inside && !manual ? row.id : null);
      const response = await complete(p.lease, p.params, signal);
      assert(response.content.trim());
    } finally {
      p.lease.release();
    }
    await x.finish("complete");
    return x.id;
  }
  const q = "Explain the math of a quadratic equation.";
  const request = await route(math, q, true);
  await route(math, q, true, true);
  await route(math, q, false);
  await route(coding, "Write JavaScript code to sum an array.", true);
  assert.equal(
    await e.choose({
      tenantId: t,
      userId: u,
      query: "hello",
      labels: ["conversation"],
      allowed: [base.id],
    }),
    undefined,
  );
  check(
    "Real Phase 2 specialist inference, explicit override, baseline and unrelated fallback",
  );
  await assert.rejects(
    e.advance(t, u, math.slot, slot.version),
    /observations/,
  );
  await route(math, q, true);
  await e.advance(t, u, math.slot, slot.version);
  const stable = await e.slot(math.slot);
  assert.equal(stable.state, "stable");
  await route(math, q, false);
  check("Stable cohort retained after expansion");
  for (let i = 0; i < 5; i++) {
    const req = await route(math, q, true, false, 100 + i);
    await e.record(
      t,
      u,
      math.slot,
      stable.version,
      req,
      i > 2,
      "Synthetic verified outcome",
    );
  }
  assert.equal((await e.slot(math.slot)).state, "baseline");
  assert.equal((await e.get(t, u, math.id)).state, "quarantined");
  check("Verified degradation rolled back only math");
  const before = await e.slot(coding.slot);
  assert.equal(before.state, "canary");
  fs.renameSync(file, file + ".offline");
  try {
    await route(coding, "Write JavaScript code to sum an array.", true).catch(
      (err) => {
        if (!/Champion unavailable/.test(err.message)) throw err;
      },
    );
  } finally {
    fs.renameSync(file + ".offline", file);
  }
  assert.equal((await e.slot(coding.slot)).state, "baseline");
  // Verify the raw recovery arm, without the support-agent template's escalation policy.
  const sample = development({
    ...math.plan.spec,
    category: "general",
    cases: 4,
  })[0];
  const measured = await e.observe(
    math,
    0,
    {
      ...sample,
      item: {
        ...sample.item,
        prompt: "Return only the number 7.",
        context: "",
        confidence: false,
        method: "number",
        expected: "7",
      },
    },
    -1,
    0,
    AbortSignal.timeout(90000),
  );
  out.recovery = {
    answer: measured.answer,
    score: measured.score,
    latency: measured.latencyMs,
    finish: measured.trace.finish,
  };
  assert(measured.answer.trim() && measured.trace.finish === "stop");
  // Separate operational liveness from correctness. Replay the known-good development memo as a behavioral reference.
  const memo = development({
    ...math.plan.spec,
    category: "math",
    cases: 24,
  })[15];
  const reference = await e.observe(
    math,
    0,
    memo,
    -1,
    0,
    AbortSignal.timeout(90000),
  );
  out.memo = {
    id: memo.item.id,
    answer: reference.answer,
    expected: memo.item.expected,
    score: reference.score,
  };
  assert.equal(reference.score, 1, JSON.stringify(out.memo));
  check("Missing artifact recovered. Real baseline inference passed");
  const b = await e.board(t, u);
  assert.equal(b.generations.length, 2);
  assert(b.windows.length >= 8);
  out.windows = b.windows;
  assert.equal(b.events.filter((x) => x.kind === "rollback").length, 2);
  assert.equal((await ctx.models.defaultModel("chat")).id, base.id);
  out.history = b.generations;
  out.health = b.health;
  out.events = b.events;
  fs.writeFileSync(
    process.argv.includes("--lifecycle")?"benchmarks/results/phase10-recovery.json":"benchmarks/results/phase9-governance.json",
    JSON.stringify(out, null, 2) + "\n",
  );
} finally {
  await f.env.cleanup();
}
