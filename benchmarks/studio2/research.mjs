import fs from "node:fs/promises";
import path from "node:path";
import { testContext } from "../../tests/helpers.ts";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { ManagedSearch } from "../../apps/server/src/modules/skills/managed-search.ts";
import { research } from "../../apps/server/src/modules/skills/web.ts";
import { researchAnswer } from "../../apps/server/src/modules/skills/research-answer.ts";
import { skillUsage } from "../../apps/server/src/modules/skills/inference-budget.ts";
process.env.NXLLM_LLAMA_SERVER = path.resolve(
  ".nxllm-dev/runtime/llama.cpp/b12774-cpu/llama-server.exe",
);
const env = await testContext({
    NXLLM_MAX_THREADS: "4",
    NXLLM_RAM_BUDGET_MB: "8192",
  }),
  managed = new ManagedSearch(
    new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models"),
  );
const evidence = { at: new Date().toISOString(), cases: [] };
try {
  const m = await env.ctx.models.importLocal(
    path.resolve(".nxllm-dev/models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
    "reference",
    "Qwen3 research acceptance",
  );
  await env.ctx.models.setDefault("chat", m.id);
  const url = await managed.ensure(),
    scope = {
      tenantId: "research-acceptance",
      signal: AbortSignal.timeout(600000),
    };
  for (const query of [
    "Latest NASA Artemis mission news November 2026",
    "New York City weather today November 30 2026",
  ]) {
    const t = Date.now(),
      r = await research(
        {
          url,
          enabled: true,
          managed: true,
          allowPrivateProvider: true,
          language: "en",
        },
        { operation: "search", query, readPages: true },
        scope.signal,
      );
    const answer = await researchAnswer(env.ctx, r.sources, query, scope);
    evidence.cases.push({
      query,
      answer,
      sources: r.sources,
      durationMs: Date.now() - t,
      usage: skillUsage(scope),
    });
    console.log(
      JSON.stringify({ query, answer, sourceCount: r.sources.length }),
    );
  }
  evidence.passed = evidence.cases.every(
    (c) => c.answer && c.sources.length > 0,
  );
  if (!evidence.passed) process.exitCode = 1;
} catch (e) {
  evidence.error = String(e.stack ?? e);
  process.exitCode = 1;
} finally {
  managed.close();
  await env.cleanup();
  await fs.writeFile(
    ".nxllm-dev/studio2-acceptance/research-evidence.json",
    JSON.stringify(evidence, null, 2),
  );
}
