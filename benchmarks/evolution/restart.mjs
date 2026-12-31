// Child process for the disposable activation interruption drill only.
import { once } from "node:events";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createContext } from "../../apps/server/src/context.ts";
import { silentLogger } from "../../apps/server/src/modules/shared/index.ts";
import { Evolution } from "../../apps/server/src/modules/evolution/index.ts";
import { Training } from "../../apps/server/src/modules/training/index.ts";
import { dev, dataDir } from "../training/lab.mjs";
assert(
  process.send &&
    process.env.NODE_ENV === "test" &&
    process.env.NXLLM_TEST_DATABASE_URL,
);
const [{ config, mode, t, u, run, slot }] = await once(process, "message");
assert.equal(config.databaseUrl, process.env.NXLLM_TEST_DATABASE_URL);
assert.match(config.databaseSchema, /^test_[a-f0-9]{24}$/);
const ctx = await createContext(config, silentLogger);
try {
  await ctx.automation.stop();
  ctx.training = new Training({
    ...ctx,
    config: {
      ...config,
      dataDir,
      modelsDir: join(dev, "models"),
      runtimeDir: join(dev, "runtime"),
    },
  });
  ctx.chat.training = ctx.training;
  const engine = new Evolution(ctx);
  if (mode === "prepare") {
    const results = await Promise.allSettled([
      engine.prepare(t, u, run),
      engine.prepare(t, u, run),
    ]);
    if (results.every((x) => x.status === "rejected")) throw results[0].reason;
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal((await engine.slot(slot)).state, "checking");
    // Avoid orphaning model workers. Exit before verification or normal service shutdown.
    await ctx.engine.pool.stopAll();
    process.exit(75);
  }
  assert.equal(mode, "resume");
  await engine.tickRecovery();
  assert.equal((await engine.slot(slot)).state, "canary");
} finally {
  await ctx.close();
  process.disconnect();
}
