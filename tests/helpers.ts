import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../apps/server/src/config";
import { createContext, type AppContext } from "../apps/server/src/context";
import { silentLogger } from "../apps/server/src/modules/shared";

/** A full application context on throw-away folders. */
export function testContext(extraEnv: Record<string, string> = {}): { ctx: AppContext; dir: string; cleanup: () => Promise<void> } {
  const dir = mkdtempSync(join(tmpdir(), "nxllm-test-"));
  const config = loadConfig({
    ...process.env,
    NXLLM_DATA_PATH: join(dir, "data"),
    NXLLM_MODELS_PATH: join(dir, "models"),
    NXLLM_RUNTIME_PATH: join(dir, "runtime"),
    NEXUS_STORAGE_DIR: "",
    NEXUS_APP_ID: "",
    ...extraEnv,
  });
  const ctx = createContext(config, silentLogger);
  return {
    ctx,
    dir,
    cleanup: async () => {
      await ctx.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
