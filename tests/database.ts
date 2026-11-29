import { randomBytes } from "node:crypto";
import { Db, schemaMigrations } from "../apps/server/src/modules/db";

export async function testDatabase(migrate = true) {
  const url = process.env.NXLLM_TEST_DATABASE_URL;
  if (!url)
    throw new Error(
      "Run npm test to use an isolated PostgreSQL cluster; production DATABASE_URL is never used by tests.",
    );
  const schema = `test_${randomBytes(12).toString("hex")}`;
  const db = new Db(url, schema);
  await db.exec(`CREATE SCHEMA ${schema}`);
  if (migrate) await db.migrate(schemaMigrations);
  return { db, schema, url };
}
