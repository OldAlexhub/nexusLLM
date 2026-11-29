import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import pg, { type PoolClient, type QueryResultRow } from "pg";
import { setTimeout as delay } from "node:timers/promises";

export type SqlValue = string | number | bigint | null | Uint8Array;
export type Params = SqlValue[];
export interface Migration {
  id: string;
  up: string;
}

/** Convert positional placeholders without touching quoted strings or comments. */
export function parameters(sql: string): string {
  let index = 0;
  return sql.replace(
    /'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\/|\?/g,
    (token) => (token === "?" ? `$${++index}` : token),
  );
}

/** PostgreSQL only. Each async transaction keeps one dedicated connection. */
export class Db {
  private readonly pool: pg.Pool;
  private readonly scope = new AsyncLocalStorage<{
    client: PoolClient;
    depth: number;
    active: boolean;
  }>();
  constructor(connectionString: string, schema = "public") {
    if (!/^postgres(?:ql)?:\/\//.test(connectionString))
      throw new Error(
        "DATABASE_URL must be a PostgreSQL connection supplied by Nexus.",
      );
    if (!/^[a-z][a-z0-9_]*$/.test(schema))
      throw new Error("Invalid database schema.");
    this.pool = new pg.Pool({
      connectionString,
      max: 8,
      connectionTimeoutMillis: 4000,
      idleTimeoutMillis: 30000,
      statement_timeout: 30000,
      options: `-c search_path=${schema},public`,
      application_name: "nexus-llm",
      types: {
        getTypeParser(oid, format) {
          if (oid === 20 || oid === 1700)
            return (value: string) => {
              const n = Number(value);
              if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER)
                throw new Error("Database numeric value exceeds safe range.");
              return n;
            };
          return pg.types.getTypeParser(oid, format);
        },
      },
    });
    this.pool.on("error", () => undefined);
  }
  async connect(): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await this.get("SELECT 1 AS connected");
        return;
      } catch {
        if (attempt === 4)
          throw new Error(
            "PostgreSQL is unavailable after 5 attempts. Verify Nexus provisioning and DATABASE_URL; no fallback database was opened.",
          );
      }
      await delay(500 * 2 ** attempt);
    }
  }
  private async query(sql: string, params: Params = []) {
    const context = this.scope.getStore();
    const client = context?.active ? context.client : this.pool;
    return client.query(
      parameters(sql),
      params.map((v) => (v instanceof Uint8Array ? Buffer.from(v) : v)),
    );
  }
  async run(sql: string, params?: Params): Promise<{ changes: number }> {
    return { changes: (await this.query(sql, params)).rowCount ?? 0 };
  }
  async get<T>(sql: string, params?: Params): Promise<T | undefined> {
    return (await this.query(sql, params)).rows[0] as T | undefined;
  }
  async all<T = QueryResultRow>(sql: string, params?: Params): Promise<T[]> {
    return (await this.query(sql, params)).rows as T[];
  }
  async exec(sql: string): Promise<void> {
    await this.query(sql);
  }
  async transaction<T>(fn: () => T | Promise<T>): Promise<T> {
    const current = this.scope.getStore();
    const outer = current?.active ? current : undefined;
    const client = outer?.client ?? (await this.pool.connect());
    const depth = (outer?.depth ?? -1) + 1;
    const savepoint = `nested_${depth}`;
    const context = { client, depth, active: true };
    try {
      await client.query(outer ? `SAVEPOINT ${savepoint}` : "BEGIN");
      const result = await this.scope.run(context, fn);
      await client.query(outer ? `RELEASE SAVEPOINT ${savepoint}` : "COMMIT");
      return result;
    } catch (error) {
      await client
        .query(outer ? `ROLLBACK TO SAVEPOINT ${savepoint}` : "ROLLBACK")
        .catch(() => undefined);
      throw error;
    } finally {
      context.active = false;
      if (!outer) client.release();
    }
  }
  /** Background work must not inherit a transaction's connection or savepoints. */
  detached<T>(fn: () => T): T {
    return this.scope.exit(fn);
  }
  async migrate(migrations: Migration[]): Promise<string[]> {
    return this.transaction(async () => {
      await this.get("SELECT pg_advisory_xact_lock(781634091)");
      await this.exec(
        "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
      );
      const applied: string[] = [];
      for (const migration of migrations) {
        const checksum = createHash("sha256")
          .update(migration.up)
          .digest("hex");
        const existing = await this.get<{ checksum: string }>(
          "SELECT checksum FROM schema_migrations WHERE id = ?",
          [migration.id],
        );
        if (existing) {
          if (existing.checksum !== checksum)
            throw new Error(`Applied migration ${migration.id} has changed.`);
          continue;
        }
        await this.exec(migration.up);
        await this.run("INSERT INTO schema_migrations VALUES (?,?,?)", [
          migration.id,
          checksum,
          new Date().toISOString(),
        ]);
        applied.push(migration.id);
      }
      return applied;
    });
  }
  async close(): Promise<void> {
    await this.pool.end();
  }
}
export const toJson = (v: unknown) => JSON.stringify(v ?? null);
export function fromJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
export { schemaMigrations } from "./schema";
