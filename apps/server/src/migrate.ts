import { Db, schemaMigrations } from "./modules/db";
const url = process.env.DATABASE_URL?.trim();
if (!url)
  throw new Error(
    "DATABASE_URL was not supplied to the migration process (missing or empty). " +
      "In Nexus Settings > Application internals, check this application's linked PostgreSQL database " +
      "and remove any empty DATABASE_URL override. The 'supplied by Nexus' label describes detection, " +
      "not the process environment. If automatic injection still fails, save this application's own " +
      "database connection URL as the secret DATABASE_URL setting and retry deployment. " +
      "Keep the connection URL inside Nexus; do not paste it into logs or support messages.",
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
