import { Db, schemaMigrations } from "./modules/db";
const url = process.env.DATABASE_URL;
if (!url)
  throw new Error(
    "DATABASE_URL is missing. Nexus must provision PostgreSQL before migrations run.",
  );
const db = new Db(url);
try {
  await db.connect();
  const applied = await db.migrate(schemaMigrations);
  console.log(
    `PostgreSQL schema ready: ${applied.length} migrations applied; ${schemaMigrations.length} expected.`,
  );
} finally {
  await db.close();
}
