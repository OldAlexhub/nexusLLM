import { createHash } from "node:crypto";
import release from "../../../package.json" with { type: "json" };
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  deriveNexusDataRoot,
  detectNexus,
  isInside,
  type NexusEnvironment,
} from "./modules/nexus-adapter";

/**
 * Typed configuration. Settings use the NXLLM_ prefix because Nexus refuses user settings named NEXUS_*.
 * PORT/HOST are owned by Nexus (it always injects 127.0.0.1 and an allocated port).
 */
export interface AppConfig {
  version: string;
  databaseUrl: string;
  databaseSchema: string;
  host: string;
  port: number;
  nexus: NexusEnvironment;
  /** Irreplaceable data: database, knowledge files, adapters. Backed up by Nexus. */
  dataDir: string;
  /** Model weights. Replaceable, not backed up. */
  modelsDir: string;
  /** Engine binaries, download cache, worker registry. Replaceable, not backed up. */
  runtimeDir: string;
  /** Built Studio SPA, if present. */
  studioDir: string | null;
  desktopDir?: string;
  publicBaseUrl: string | null;
  verifyNetworkTime: boolean;
  limits: {
    ramBudgetMb: number | null;
    maxThreads: number | null;
    idleUnloadMinutes: number;
  };
  /** 32-byte key material for encrypting secrets at rest (from APP_SECRET, else a local key file). */
  masterKeySource: "app_secret" | "key_file";
  masterKey: Buffer | null;
  /** Problems the owner must fix; shown in Studio. The server still starts. */
  warnings: string[];
  dev: boolean;
}

function repoRoot(): string | null {
  let d = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (
      existsSync(join(d, "package.json")) &&
      existsSync(join(d, "apps", "server"))
    )
      return d;
    d = dirname(d);
  }
  return null;
}

function num(v: string | undefined): number | null {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl)
    throw new Error(
      "DATABASE_URL is required. Select Create New PostgreSQL Database in Nexus.",
    );
  const warnings: string[] = [];
  const nexus = detectNexus(env);
  const root = repoRoot();
  const dev = !nexus.managed && env.NODE_ENV !== "production" && !!root;

  const standaloneBase =
    process.platform === "win32"
      ? join(env.ProgramData ?? "C:\\ProgramData", "NexusLLM")
      : join(
          env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"),
          "nexus-llm",
        );
  const devBase = root ? join(root, ".nxllm-dev") : standaloneBase;

  const dataDir = resolve(
    env.NXLLM_DATA_PATH?.trim() ||
      nexus.storageDir ||
      (dev ? join(devBase, "data") : join(standaloneBase, "data")),
  );
  const derivedRoot = nexus.storageDir
    ? deriveNexusDataRoot(nexus.storageDir)
    : null;
  const sideBase =
    derivedRoot ??
    (dev
      ? devBase
      : nexus.storageDir
        ? join(dirname(dataDir), "NexusLLM")
        : standaloneBase);
  let modelsDir = resolve(
    env.NXLLM_MODELS_PATH?.trim() ||
      (dev ? join(sideBase, "models") : "C:/models"),
  );
  let runtimeDir = resolve(
    env.NXLLM_RUNTIME_PATH?.trim() || join(sideBase, "runtime"),
  );

  // Model files inside backed-up folders would bloat every backup (and the release folder is copied per deploy).
  const forbidden = [dataDir, ...(root && nexus.managed ? [root] : [])];
  for (const [label, dir] of [
    ["NXLLM_MODELS_PATH", modelsDir],
    ["NXLLM_RUNTIME_PATH", runtimeDir],
  ] as const) {
    if (forbidden.some((f) => isInside(f, dir))) {
      throw new Error(
        `${label} must be outside the release and backed-up application storage. The configured path has not been changed.`,
      );
    }
  }

  for (const d of [dataDir, modelsDir, runtimeDir])
    mkdirSync(d, { recursive: true });

  const studioCandidates = [
    env.NXLLM_STUDIO_DIR,
    root ? join(root, "apps", "studio", "dist") : undefined,
    join(dirname(fileURLToPath(import.meta.url)), "..", "..", "studio", "dist"),
  ].filter((p): p is string => !!p && existsSync(join(p, "index.html")));

  const appSecret = env.APP_SECRET?.trim();
  if (!dev && env.NODE_ENV !== "test" && (!appSecret || appSecret.length < 32))
    throw new Error(
      "A stable APP_SECRET of at least 32 characters is required. Nexus generates it automatically.",
    );

  return {
    version: release.version,
    databaseUrl,
    databaseSchema:
      env.NODE_ENV === "test" ? env.NXLLM_TEST_SCHEMA || "public" : "public",
    host: env.HOST?.trim() || "127.0.0.1",
    port: Number(env.PORT ?? "8787"),
    nexus,
    dataDir,
    modelsDir,
    runtimeDir,
    studioDir: studioCandidates[0] ? resolve(studioCandidates[0]) : null,
    desktopDir: join(dirname(fileURLToPath(import.meta.url)), "..", "..", "desktop", "dist"),
    verifyNetworkTime: env.NXLLM_TOTP_CLOCK !== "system",
    publicBaseUrl:
      env.NXLLM_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "") || null,
    limits: {
      ramBudgetMb: num(env.NXLLM_RAM_BUDGET_MB),
      maxThreads: num(env.NXLLM_MAX_THREADS),
      idleUnloadMinutes: num(env.NXLLM_IDLE_UNLOAD_MINUTES) ?? 15,
    },
    masterKeySource: appSecret ? "app_secret" : "key_file",
    masterKey: appSecret
      ? createHash("sha256").update(`nexus-llm:${appSecret}`).digest()
      : null,
    warnings,
    dev,
  };
}
