import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import {
  labs,
  generate,
  fingerprint,
} from "../../apps/server/src/modules/academy/labs.ts";
import { grade } from "../../apps/server/src/modules/academy/grade.ts";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { runScience } from "../../apps/server/src/modules/skills/science.ts";
import { hash } from "../../apps/server/src/modules/learning/diagnosis.ts";
import { setup } from "../learning/fixture.mjs";
import { partitions } from "../../apps/server/src/modules/learning/isolation.ts";
const f = await setup();
try {
  const runtime = new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models"),
    signal = AbortSignal.timeout(900000),
    env = { runtime, signal };
  const gate = await partitions(f.db, f.t);
  const set = [],
    seen = new Set(),
    families = new Set(),
    summary = {};
  const begin = performance.now(),
    cpu = process.cpuUsage();
  let collisions = 0,
    overlap = 0,
    fail = 0,
    accept = 0,
    reject = 0;
  for (const lab of labs) {
    const start = performance.now(),
      group = [];
    for (let i = 0; group.length < 100 && i < 500; i++) {
      const seed = parseInt(hash("practice-" + i).slice(0, 6), 16);
      const e = generate(
        lab,
        seed,
        (i % 6) + 1,
        i % 5 === 0 ? "transfer" : "closed",
        lab === "programming" ? "javascript" : "python",
        undefined,
        lab === "mathematics" && i % 3 === 0 ? "multiplication" : "",
      );
      const fp = fingerprint(e);
      if (seen.has(fp)) {
        collisions++;
        continue;
      }
      if (gate.check(e.prompt, e.family) || gate.check(e.key, e.family)) {
        overlap++;
        continue;
      }
      seen.add(fp);
      families.add(e.family);
      group.push(e);
    }
    assert.equal(group.length, 100);
    if (lab === "statistics") {
      const res = await runScience(
        runtime,
        {
          language: "python",
          code:
            "import statistics\n" +
            group
              .map(
                (e) =>
                  "print(statistics." +
                  e.family +
                  "([v for v in [" +
                  e.values +
                  ",None] if v is not None]))",
              )
              .join("\n"),
          csv: "value\n0\n",
        },
        signal,
      );
      assert.ok(res.ok, res.error);
      const values = res.output.trim().split(/\s+/).map(Number);
      assert.equal(values.length, 100);
      for (const [i, e] of group.entries()) {
        const expected = values[i];
        if (Math.abs(Number(e.key) - expected) > 1e-6) fail++;
        if (Math.abs(expected + 1 - Number(e.key)) <= 1e-6) accept++;
        if (Math.abs(expected - Number(e.key)) > 1e-6) reject++;
      }
    } else
      for (const e of group) {
        const good = await grade(e, e.key, env);
        const wrong =
          lab === "programming"
            ? "x + 12345"
            : lab === "sql"
              ? "SELECT COUNT(*) FROM t JOIN teams ON team=code"
              : e.formula
                ? String(Number(e.key) + 1)
                : e.key.includes(",")
                  ? e.key.split(",")[0] + ",-1"
                  : e.key === "yes"
                    ? "no"
                    : "yes";
        const bad = await grade(e, wrong, env);
        if (!good.verified || !bad.verified) fail++;
        if (good.score !== 1) reject++;
        if (bad.score === 1) accept++;
      }
    set.push(...group);
    summary[lab] = {
      count: group.length,
      families: [...new Set(group.map((e) => e.family))],
      ms: Math.round(performance.now() - start),
    };
    console.log(lab, summary[lab], { fail, accept, reject });
  }
  const duration = performance.now() - begin;
  const data = set.map((e) => JSON.stringify(e)).join("\n") + "\n";
  const result = {
    summary,
    guard: gate.stamp,
    hash: hash(data),
    unique: seen.size,
    families: families.size,
    collisions,
    overlap,
    fail,
    accept,
    reject,
    ms: Math.round(duration),
    perSecond: (1000 * set.length) / duration,
    cpu: process.cpuUsage(cpu),
    peakRSSKiB: process.resourceUsage().maxRSS,
  };
  assert.equal(fail + accept + reject, 0);
  writeFileSync(
    "benchmarks/results/academy-collection.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  writeFileSync("benchmarks/results/academy-practice.jsonl", data);
} finally {
  await f.env.cleanup();
}
