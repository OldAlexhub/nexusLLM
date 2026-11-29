import pg, { type Client } from "pg";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "../shared";

const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/);
export const lookupSchema = z
  .object({
    schema: identifier.default("public"),
    table: identifier,
    columns: z.array(identifier).min(1).max(10),
    filterColumns: z.array(identifier).max(8).default([]),
    fixedFilters: z.record(identifier, z.string().max(1000)).default({}),
    maxRows: z.number().int().min(1).max(20).default(10),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      new Set(value.columns).size !== value.columns.length ||
      new Set(value.filterColumns).size !== value.filterColumns.length ||
      Object.keys(value.fixedFilters).length > 4 ||
      value.filterColumns.some((c) => c in value.fixedFilters)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Columns must be distinct; fixed workspace filters cannot also be agent parameters.",
      });
  });
export type Lookup = z.infer<typeof lookupSchema>;
export type Connection = { url: string; transport: "tls" | "loopback" };
const quote = (s: string) => '"' + identifier.parse(s) + '"';
export function connectionOptions(
  connection: Connection,
  ownDatabaseUrl: string,
) {
  let url: URL, own: URL;
  try {
    url = new URL(connection.url);
    own = new URL(ownDatabaseUrl);
  } catch {
    throw AppError.invalid("Provide a valid PostgreSQL connection URL.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const user = decodeURIComponent(url.username),
    password = decodeURIComponent(url.password),
    database = decodeURIComponent(url.pathname.slice(1));
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.search ||
    url.hash ||
    !host ||
    !user ||
    !password ||
    !database ||
    database.includes("/") ||
    [host, user, password, database].some((v) => v.includes("\0")) ||
    user.length > 128 ||
    database.length > 128 ||
    password.length > 4096 ||
    !Number.isInteger(Number(url.port || 5432)) ||
    Number(url.port || 5432) < 1 ||
    Number(url.port || 5432) > 65535
  )
    throw AppError.invalid(
      "Use a PostgreSQL URL with explicit user, password and database, without query options.",
    );
  // Conservative exclusion also prevents hostname aliases from exposing this application's database.
  if (database === decodeURIComponent(own.pathname.slice(1)))
    throw AppError.forbidden(
      "The application's own database cannot be exposed as an agent tool.",
    );
  if (
    connection.transport === "loopback" &&
    !["127.0.0.1", "::1"].includes(host)
  )
    throw AppError.invalid(
      "Unencrypted database connections require a literal loopback address.",
    );
  return {
    host,
    port: Number(url.port || 5432),
    user,
    password,
    database,
    ssl: connection.transport === "tls" ? { rejectUnauthorized: true } : false,
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
    lock_timeout: 500,
    query_timeout: 4000,
    idle_in_transaction_session_timeout: 5000,
    application_name: "nexus-llm-approved-lookup",
    options:
      "-c default_transaction_read_only=on -c search_path=pg_catalog -c work_mem=4MB -c max_parallel_workers_per_gather=0 -c timezone=UTC",
  };
}
export function lookupQuery(definition: Lookup, input: unknown) {
  const values = z
    .record(z.string().max(63), z.string().max(1000))
    .parse(input);
  if (
    Object.keys(values).some((key) => !definition.filterColumns.includes(key))
  )
    throw AppError.forbidden("The lookup contains an unapproved filter.");
  const entries = Object.entries({ ...definition.fixedFilters, ...values });
  const columns = definition.columns
    .map((c) => `left(${quote(c)}::text,2001) AS ${quote(c)}`)
    .join(",");
  return {
    text: `SELECT ${columns} FROM ${quote(definition.schema)}.${quote(definition.table)}${entries.length ? " WHERE " + entries.map(([key], i) => `${quote(key)}::text=$${i + 1}`).join(" AND ") : ""} ORDER BY ${definition.columns.map((c) => quote(c) + "::text").join(",")} LIMIT ${definition.maxRows + 1}`,
    values: entries.map(([, value]) => value),
  };
}
async function schemaIdentity(client: Client, definition: Lookup) {
  const role = (
    await client.query(
      `SELECT rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user`,
    )
  ).rows[0];
  if (!role || Object.values(role).some(Boolean))
    throw AppError.forbidden(
      "Use a dedicated read-only PostgreSQL login without elevated role privileges.",
    );
  const table = `${quote(definition.schema)}.${quote(definition.table)}`;
  const columns = [
    ...new Set([
      ...definition.columns,
      ...definition.filterColumns,
      ...Object.keys(definition.fixedFilters),
    ]),
  ].sort();
  // A zero-row SELECT holds ACCESS SHARE until transaction end while accepting
  // column-level grants. Explicit LOCK TABLE would require whole-table SELECT.
  await client.query(
    `SELECT ${columns.map(quote).join(",")} FROM ${table} LIMIT 0`,
  );
  const writable = (
    await client.query(
      `SELECT has_table_privilege(current_user,$1,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') AS writes,has_schema_privilege(current_user,$2,'CREATE') AS creates`,
      [table, definition.schema],
    )
  ).rows[0];
  if (writable?.writes || writable?.creates)
    throw AppError.forbidden(
      "The lookup login must not have write privileges on the selected table or CREATE in its schema.",
    );
  const metadata = (
    await client.query(
      `SELECT c.oid::text AS relation,c.relkind,a.attname,t.typname,t.typnamespace::regnamespace::text AS type_schema,a.attnum
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid JOIN pg_type t ON t.oid=a.atttypid
    WHERE n.nspname=$1 AND c.relname=$2 AND a.attname=ANY($3::text[]) AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attname`,
      [definition.schema, definition.table, columns],
    )
  ).rows;
  const safeTypes = [
    "text",
    "varchar",
    "bpchar",
    "bool",
    "int2",
    "int4",
    "int8",
    "float4",
    "float8",
    "numeric",
    "date",
    "timestamp",
    "timestamptz",
    "uuid",
    "json",
    "jsonb",
  ];
  if (
    metadata.length !== columns.length ||
    metadata.some(
      (c) =>
        !["r", "p"].includes(c.relkind) ||
        c.type_schema !== "pg_catalog" ||
        !safeTypes.includes(c.typname),
    )
  )
    throw AppError.invalid(
      "Choose existing columns with supported built-in types on a regular table. Views, foreign tables and custom types are not supported.",
    );
  return createHash("sha256").update(JSON.stringify(metadata)).digest("hex");
}
export async function databaseLookup(
  connection: Connection,
  ownDatabaseUrl: string,
  definition: Lookup,
  signal: AbortSignal,
  request?: { input: unknown; schemaHash: string },
) {
  signal.throwIfAborted();
  const query = request ? lookupQuery(definition, request.input) : null;
  const client = new pg.Client(connectionOptions(connection, ownDatabaseUrl));
  client.on("error", () => {});
  const stop = () => {
    void client.end().catch(() => {});
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    await client.connect();
    signal.throwIfAborted();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const schemaHash = await schemaIdentity(client, definition);
    if (!request)
      return {
        schemaHash,
        rows: [] as Record<string, string | null>[],
        truncated: false,
      };
    if (schemaHash !== request.schemaHash)
      throw AppError.conflict(
        "The approved database schema changed. Revoke and review a new lookup.",
      );
    const result = await client.query(query!);
    signal.throwIfAborted();
    let truncated = result.rows.length > definition.maxRows;
    const rows = result.rows.slice(0, definition.maxRows).map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => {
          if (typeof value === "string" && value.length > 2000) {
            truncated = true;
            return [key, value.slice(0, 2000)];
          }
          return [key, value];
        }),
      ),
    ) as Record<string, string | null>[];
    if (Buffer.byteLength(JSON.stringify(rows)) > 64000)
      throw AppError.invalid(
        "The lookup result exceeds 64 KB. Select fewer columns or rows.",
      );
    return { schemaHash, rows, truncated };
  } catch (error) {
    if (signal.aborted)
      throw AppError.unavailable("Database lookup cancelled or timed out.");
    if (error instanceof AppError) throw error;
    throw AppError.unavailable(
      "Database lookup failed. Check the server, certificate, dedicated read-only login and selected table permissions.",
    );
  } finally {
    signal.removeEventListener("abort", stop);
    await client.end().catch(() => {});
  }
}
