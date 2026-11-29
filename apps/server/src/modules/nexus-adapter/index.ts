import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";

/**
 * Nexus Deployment Adapter (runtime half). Everything Nexus LLM knows about its host lives here, derived from
 * the Nexus Server source (see docs/NEXUS_COMPATIBILITY.md). The other half is infrastructure/nexus/.
 */

export interface NexusEnvironment {
  /** Running as a Nexus-supervised application. */
  managed: boolean;
  appId: string | null;
  /** NEXUS_STORAGE_DIR: persistent, backed-up folder outside releases. */
  storageDir: string | null;
  apiUrl: string | null;
  hasApiToken: boolean;
}

export function detectNexus(
  env: NodeJS.ProcessEnv = process.env,
): NexusEnvironment {
  const storageDir = env.NEXUS_STORAGE_DIR?.trim() || null;
  const appId = env.NEXUS_APP_ID?.trim() || null;
  return {
    managed: !!(storageDir || appId),
    appId,
    storageDir,
    apiUrl: env.NEXUS_API_URL?.trim() || null,
    hasApiToken: !!env.NEXUS_API_TOKEN,
  };
}

/**
 * Nexus places app storage at <root>\Storage\<appId>\local (packages/storage persistentDir + setup.ts data paths).
 * Replaceable data (models, engine binaries) belongs beside, not inside, so Nexus backups stay small.
 * Returns <root>\NexusLLM when the shape matches, otherwise null.
 */
export function deriveNexusDataRoot(storageDir: string): string | null {
  const local = resolve(storageDir);
  if (basename(local).toLowerCase() !== "local") return null;
  const appFolder = dirname(local);
  const storageRoot = dirname(appFolder);
  const root = dirname(storageRoot);
  if (!root || root === storageRoot) return null;
  return join(root, "NexusLLM");
}

export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export type Surface = "private" | "public";

/**
 * Which surface a request arrived on, from its Host header. Behind Nexus, Caddy forwards to this app only through
 * the loopback-bound *.nexus.localhost site, WireGuard-restricted IP:port sites, or public site blocks matching the
 * app's public domains. So a DNS name other than *.localhost means "came from the public internet".
 */
export function classifySurface(hostHeader: string | undefined): Surface {
  const host = (hostHeader ?? "").trim().toLowerCase();
  if (!host) return "private"; // HTTP/1.0 direct loopback clients; the server only listens on loopback.
  const name = host.startsWith("[")
    ? host.slice(1, host.indexOf("]"))
    : host.replace(/:\d+$/, "");
  if (name === "localhost" || name.endsWith(".localhost")) return "private";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return "private"; // loopback or WireGuard IP literal
  if (name.includes(":")) return "private"; // IPv6 literal
  return "public";
}

/** Minimal client for the Nexus app API (apps/server/src/http/routes/app-api.ts). Read-only use. */
export class NexusAppClient {
  constructor(
    private readonly apiUrl: string,
    private readonly token: string,
  ) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): NexusAppClient | null {
    if (!env.NEXUS_API_URL || !env.NEXUS_API_TOKEN) return null;
    return new NexusAppClient(env.NEXUS_API_URL, env.NEXUS_API_TOKEN);
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.apiUrl}${path}`, {
      headers: { Authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`Nexus answered ${res.status}`);
    return (await res.json()) as T;
  }

  async me() {
    return await this.get<Record<string, unknown>>("/me");
  }

  async health() {
    return await this.get<{
      status: string;
      database: string;
      storage: string;
    }>("/health");
  }
}
