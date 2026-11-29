import { access, constants } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AppContext } from "../../context";
import { schemaMigrations } from "../db";

export async function readiness(ctx: AppContext) {
  let database = false;
  let migrations = false;
  try {
    const rows = await ctx.db.all<{ id: string }>(
      "SELECT id FROM schema_migrations",
    );
    database = true;
    migrations = schemaMigrations.every((m) => rows.some((r) => r.id === m.id));
  } catch {
    /* Report an unavailable dependency without disclosing connection credentials. */
  }
  const writable = async (path: string) => {
    try {
      await access(path, constants.R_OK | constants.W_OK);
      return true;
    } catch {
      return false;
    }
  };
  const storage = await writable(ctx.config.dataDir);
  const modelsDirectory = await writable(ctx.config.modelsDir);
  const studio =
    !!ctx.config.studioDir &&
    existsSync(join(ctx.config.studioDir, "index.html"));
  const runtime = !!ctx.engine.runtime.serverPath();
  let chatModel = false;
  if (database) {
    try {
      chatModel = !!(await ctx.models.defaultModel("chat"));
    } catch {
      /* unavailable */
    }
  }
  return {
    ready: database && migrations && storage && modelsDirectory && studio,
    database: {
      engine: "postgresql",
      connected: database,
      migrationsCurrent: migrations,
      expectedMigrations: schemaMigrations.length,
    },
    storage,
    modelsDirectory,
    studio,
    runtime,
    chatModel,
    inference:
      !runtime || !chatModel
        ? "not_available"
        : ctx.engine.pool.lastVerifiedInference
          ? "verified_this_process"
          : "available_unverified",
    lastVerifiedInference: ctx.engine.pool.lastVerifiedInference,
  };
}
