import { loadConfig } from "./config";
import { createContext } from "./context";
import { buildServer } from "./http/server";
import { createLogger } from "./modules/shared";

/**
 * Nexus LLM server entry. Under Nexus Server this process is supervised (PORT/HOST injected, health probed at /health,
 * stopped with taskkill). It opens its port immediately and loads models only when first needed.
 */
async function main() {
  const log = createLogger({
    level:
      (process.env.NXLLM_LOG_LEVEL as
        "debug" | "info" | "warn" | "error" | undefined) ?? "info",
  });
  const config = loadConfig();
  const ctx = await createContext(config, log);
  for (const w of config.warnings) log.warn(w);

  const app = await buildServer(ctx);
  await app.listen({ host: config.host, port: config.port });
  log.info("Nexus LLM is running", {
    url: `http://${config.host}:${config.port}`,
    mode: config.nexus.managed
      ? "nexus"
      : config.dev
        ? "development"
        : "standalone",
    data: config.dataDir,
    models: config.modelsDir,
    studio: config.studioDir ? "built" : "not built",
  });

  const code = await ctx.identity.issueSetupCode();
  if (code)
    log.info(
      `First-run setup code: ${code} (open Nexus LLM Studio on this server or the private network and enter it)`,
    );

  await ctx.engine.pool.start();
  ctx.jobs.start();

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("shutting down", { signal });
    await app.close().catch(() => undefined);
    await ctx.close().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGBREAK", () => void shutdown("SIGBREAK"));
  process.on("unhandledRejection", (e) =>
    log.error("unhandled rejection", { err: e as Error }),
  );
}

main().catch((e) => {
  process.stderr.write(
    `${new Date().toISOString()} ERROR Nexus LLM could not start: ${(e as Error).stack ?? e}\n`,
  );
  process.exit(1);
});
