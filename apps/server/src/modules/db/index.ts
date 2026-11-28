import { DatabaseSync, type StatementSync } from "node:sqlite";
import { nowIso } from "../shared";

export type SqlValue = string | number | bigint | null | Uint8Array;
export type Params = SqlValue[] | Record<string, SqlValue>;

export interface Migration {
  id: string;
  up: string;
}

/**
 * Thin wrapper over node:sqlite. WAL mode lets two Nexus LLM instances share the file during Nexus's
 * zero-downtime update overlap; Nexus backs the file up with SQLite's online backup API.
 */
export class Db {
  readonly raw: DatabaseSync;
  private readonly cache = new Map<string, StatementSync>();
  private depth = 0;

  constructor(readonly path: string) {
    this.raw = new DatabaseSync(path);
    this.raw.exec("PRAGMA journal_mode = WAL");
    this.raw.exec("PRAGMA synchronous = NORMAL");
    this.raw.exec("PRAGMA foreign_keys = ON");
    this.raw.exec("PRAGMA busy_timeout = 8000");
  }

  private stmt(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      // Bounded cache: dynamic IN-lists produce many distinct statements.
      if (this.cache.size >= 400) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(sql, s);
    }
    return s;
  }

  private bind(s: StatementSync, params?: Params) {
    if (!params) return [] as SqlValue[];
    return Array.isArray(params) ? params : [params];
  }

  run(sql: string, params?: Params): { changes: number; lastInsertRowid: number } {
    const s = this.stmt(sql);
    const r = s.run(...(this.bind(s, params) as never[]));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get<T>(sql: string, params?: Params): T | undefined {
    const s = this.stmt(sql);
    return s.get(...(this.bind(s, params) as never[])) as T | undefined;
  }

  all<T>(sql: string, params?: Params): T[] {
    const s = this.stmt(sql);
    return s.all(...(this.bind(s, params) as never[])) as T[];
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  /** Nested-safe transaction (savepoints). BEGIN IMMEDIATE avoids writer upgrade deadlocks across instances. */
  transaction<T>(fn: () => T): T {
    const name = `sp${this.depth}`;
    if (this.depth === 0) this.raw.exec("BEGIN IMMEDIATE");
    else this.raw.exec(`SAVEPOINT ${name}`);
    this.depth++;
    try {
      const out = fn();
      this.depth--;
      if (this.depth === 0) this.raw.exec("COMMIT");
      else this.raw.exec(`RELEASE ${name}`);
      return out;
    } catch (e) {
      this.depth--;
      if (this.depth === 0) this.raw.exec("ROLLBACK");
      else this.raw.exec(`ROLLBACK TO ${name}; RELEASE ${name}`);
      throw e;
    }
  }

  /** Forward-only migrations, recorded by id. Additive within a minor version so rollbacks keep working. */
  migrate(migrations: Migration[]): string[] {
    this.raw.exec("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    const done = new Set(this.all<{ id: string }>("SELECT id FROM schema_migrations").map((r) => r.id));
    const applied: string[] = [];
    for (const m of migrations) {
      if (done.has(m.id)) continue;
      this.transaction(() => {
        // Another instance may have applied it between our read and the write lock.
        if (this.get("SELECT 1 AS x FROM schema_migrations WHERE id = ?", [m.id])) return;
        this.raw.exec(m.up);
        this.run("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)", [m.id, nowIso()]);
        applied.push(m.id);
      });
    }
    return applied;
  }

  close(): void {
    this.cache.clear();
    this.raw.close();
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
