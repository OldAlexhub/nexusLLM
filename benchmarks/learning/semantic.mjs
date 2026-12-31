import { resolve } from "node:path";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { setup } from "./fixture.mjs";
import { hash } from "../../apps/server/src/modules/learning/diagnosis.ts";
import { buildServer } from "../../apps/server/src/http/server.ts";
process.env.NXLLM_LLAMA_SERVER = resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const f = await setup(),
  { ctx, l, s, p, db, t, u } = f,
  app = await buildServer(ctx);
try {
  await l.configure(s, { ...p, semantic: true });
  const auth = await ctx.identity.createSession(u, t, {
    ip: null,
    userAgent: null,
    mfa: false,
  });
  const run = async () => {
    const started = Date.now();
    const response = await app.inject({
      method: "POST",
      url: "/api/studio/learning",
      headers: {
        cookie: "nxllm_session=" + auth.token,
        "x-nexus-llm": "studio",
      },
      payload: { op: "similar" },
    });
    assert.equal(response.statusCode, 200, response.body);
    return { ...response.json(), ms: Date.now() - started };
  };
  for (const [capability, fault] of [
    ["locating contract amendments", "wrong document"],
    ["finding contract amendments", "wrong document"],
    ["rate calculation", "arithmetic"],
  ]) {
    const r = await db.get(
      "INSERT INTO learning_events(tenant_id,user_id,scope,ref,kind,next_at,state) VALUES(?,?,'',?,'offline',NULL,'processed') RETURNING *",
      [t, u, capability],
    );
    await l.save(
      r,
      {
        data: {
          domain: "contracts",
          capability,
          population: "synthetic",
          outcome: "failure",
          method: "controlled",
          fault,
        },
        key: hash(capability),
      },
      p,
      false,
    );
  }
  const fallback = await run();
  assert.equal(fallback.mode, "taxonomy");
  assert.equal(fallback.pairs.length, 1);
  const name = "nomic-embed-text-v1.5.Q4_K_M.gguf";
  const model = await ctx.models.importLocal(
    resolve(".nxllm-dev/models", name),
    "reference",
    name,
  );
  await ctx.models.setDefault("embedding", model.id);
  const semantic = await run();
  assert.equal(semantic.mode, model.id);
  assert.ok(semantic.pairs.length <= 1);
  const record = { fallback, semantic: { ...semantic, mode: name } };
  console.log(record);
  writeFileSync(
    "benchmarks/results/learning-semantic.json",
    JSON.stringify(record, null, 2),
  );
} finally {
  await app.close();
  await f.env.cleanup();
}
