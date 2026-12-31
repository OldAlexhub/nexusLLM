// Recheck committed evidence without loading weights or a database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { digest } from "../../apps/server/src/modules/evaluation/definition.ts";
import { libraryHash } from "../../apps/server/src/modules/evaluation/library.ts";
import { select } from "../../apps/server/src/modules/evaluation/protocol.ts";
import {
  summarize,
  paired,
} from "../../apps/server/src/modules/evaluation/statistics.ts";
import { verify } from "../../apps/server/src/modules/evaluation/verify.ts";
const report = (key) =>
  JSON.parse(
    readFileSync("benchmarks/results/phase1-" + key + ".json", "utf8"),
  );
assert.equal(report("library-validation").libraryHash, libraryHash);
for (const key of ["quick", "standard", "custom", "adapter"]) {
  const run = report(key),
    config = run.lab_config;
  assert.equal(config.libraryHash, libraryHash);
  const cases = select(config);
  assert.equal(digest(cases), run.hash);
  assert.equal(
    run.observations.length,
    cases.length * run.targets.length * config.trials,
  );
  const seen = new Set();
  for (const m of run.observations) {
    const c = cases[m.index];
    assert.equal(c.id, m.id);
    assert.equal(c.version, m.version);
    assert.notEqual(c.partition, "protected");
    const id = [m.target, m.index, m.trial].join(":");
    assert.ok(!seen.has(id));
    seen.add(id);
    const result = await verify(
      c,
      m.answer,
      undefined,
      m.trace.finish === "length",
    );
    assert.equal(m.outcome, result.outcome, c.id);
    assert.equal(m.score, result.score, c.id);
  }
  const measurements = (i) => run.observations.filter((m) => m.target === i);
  for (const [i, s] of run.summary.entries())
    assert.deepEqual(summarize(cases, measurements(i)), s);
  if (run.paired)
    assert.deepEqual(
      paired(
        cases,
        measurements(0),
        cases,
        measurements(1),
        run.targets[0].mode === run.targets[1].mode,
      ),
      run.paired,
    );
  console.log(key, seen.size, "responses verified");
}
// The interruption test uses seed 200 and two trials. Reconstruct that sample independently.
assert.equal(
  digest(select({ ...report("quick").lab_config, seed: 200, trials: 2 })),
  report("recovery").hash,
);
const flow = report("workflows");
const full = report("comprehensive");
assert.equal(full.hash, libraryHash);
assert.equal(full.summary.uniqueCases, 1000);
assert.equal(
  Object.values(full.outcomes).reduce((s, v) => s + v, 0),
  1000,
);
assert.equal(
  full.summary.accuracy,
  (full.outcomes.correct + full.outcomes.appropriately_uncertain) /
    full.summary.n,
);
for (const [group, counts] of [
  [full.categories, Array(10).fill(100)],
  [full.difficulty, [250, 350, 250, 150]],
  [full.partitions, [600, 200, 200]],
]) {
  const values = Object.values(group);
  assert.deepEqual(
    values.map((s) => s.total),
    counts,
  );
  assert.equal(
    values.reduce((n, s) => n + s.n, 0),
    full.summary.n,
  );
  assert.equal(
    values.reduce((n, s) => n + Math.round(s.accuracy * s.n), 0),
    Math.round(full.summary.n * full.summary.accuracy),
  );
}
assert.equal("observations" in full, false);
console.log("Comprehensive aggregates verified");
assert.ok(
  flow.observations.some(
    (o) => o.evidence.advisory?.total >= 6 && o.score === null,
  ),
);
assert.ok(
  flow.observations.some((o) => o.trace.skill === "calculate" && o.score === 1),
);
assert.ok(flow.immutableAfterArchive && flow.reviewPersistence);
console.log("Historical snapshot, workflow and advisory checks passed.");
