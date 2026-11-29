import pg from "pg";
import { randomBytes } from "node:crypto";

/** A separate database and least-privileged login in the disposable test cluster. */
export async function databaseToolFixture() {
  const root = process.env.NXLLM_TEST_DATABASE_URL;
  if (!root || process.env.NODE_ENV !== "test")
    throw new Error("Disposable PostgreSQL is required.");
  const suffix = randomBytes(8).toString("hex"),
    database = `lookup_${suffix}`,
    role = `reader_${suffix}`,
    password = randomBytes(24).toString("hex");
  const admin = new pg.Client({ connectionString: root });
  await admin.connect();
  await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
  await admin.query(`CREATE DATABASE ${database}`);
  const sourceUrl = new URL(root);
  sourceUrl.pathname = `/${database}`;
  const source = new pg.Client({ connectionString: sourceUrl.href });
  await source.connect();
  await source.query(
    "CREATE TABLE public.inventory (company text, sku text, stock integer, secret text)",
  );
  await source.query(
    "INSERT INTO public.inventory VALUES ('A','bolts',17,'private-a'),('A','nuts',6,'private-a'),('B','bolts',42,'private-b')",
  );
  await source.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
  await source.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await source.query(
    `GRANT SELECT(company,sku,stock) ON public.inventory TO ${role}`,
  );
  const url = new URL(sourceUrl);
  url.username = role;
  url.password = password;
  return {
    source,
    role,
    url: url.href,
    password,
    input: {
      name: "Approved inventory",
      description: "Look up inventory stock by sku for company A",
      connectionUrl: url.href,
      transport: "loopback" as const,
      approved: true as const,
      lookup: {
        schema: "public",
        table: "inventory",
        columns: ["sku", "stock"],
        filterColumns: ["sku"],
        fixedFilters: { company: "A" },
        maxRows: 2,
      },
    },
    cleanup: async () => {
      await source.end();
      if (
        !/^lookup_[a-f0-9]{16}$/.test(database) ||
        !/^reader_[a-f0-9]{16}$/.test(role)
      )
        throw new Error("Invalid fixture cleanup target");
      await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
      await admin.query(`DROP ROLE ${role}`);
      await admin.end();
    },
  };
}
