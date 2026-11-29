import { testDatabase } from "./database";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { loadConfig } from "../apps/server/src/config";
import { createContext, type AppContext } from "../apps/server/src/context";
import { silentLogger } from "../apps/server/src/modules/shared";

/** A full application context on throw-away folders. */
export async function testContext(
  extraEnv: Record<string, string> = {},
): Promise<{ ctx: AppContext; dir: string; cleanup: () => Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "nxllm-test-"));
  const isolated = await testDatabase(false);
  await isolated.db.close();
  const config = loadConfig({
    ...process.env,
    ...extraEnv,
    NODE_ENV: "test",
    DATABASE_URL: isolated.url,
    NXLLM_TEST_SCHEMA: isolated.schema,
    NXLLM_DATA_PATH: join(dir, "data"),
    NXLLM_MODELS_PATH: join(dir, "models"),
    NXLLM_RUNTIME_PATH: join(dir, "runtime"),
    NEXUS_STORAGE_DIR: "",
    NEXUS_APP_ID: "",
  });
  const ctx = await createContext(config, silentLogger);
  return {
    ctx,
    dir,
    cleanup: async () => {
      await ctx.close();
      const target = resolve(dir);
      if (
        !target.startsWith(resolve(tmpdir()) + sep) ||
        !target.includes("nxllm-test-")
      )
        throw new Error("Unsafe test cleanup path.");
      rmSync(target, { recursive: true, force: true });
    },
  };
}
