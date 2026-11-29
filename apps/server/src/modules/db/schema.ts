import { readFileSync, readdirSync } from "node:fs";
import type { Migration } from "./index";
const folder = new URL("./migrations/", import.meta.url);
export const schemaMigrations: Migration[] = readdirSync(folder)
  .filter((name) => /^pg_\d+.*\.sql$/.test(name))
  .sort()
  .map((name) => ({
    id: name.slice(0, -4),
    up: readFileSync(new URL(name, folder), "utf8"),
  }));
if (!schemaMigrations.length)
  throw new Error("PostgreSQL migrations are missing from this release.");
