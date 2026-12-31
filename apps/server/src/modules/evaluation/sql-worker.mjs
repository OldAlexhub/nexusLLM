import { workerData, parentPort } from "node:worker_threads";
import { DatabaseSync, constants as c } from "node:sqlite";
const db = new DatabaseSync(":memory:", { allowExtension: false });
try {
  if (!db.setAuthorizer || !db.prepare("select 1").setReturnArrays)
    throw Error("missing dependency");
  db.exec(
    "PRAGMA temp_store=MEMORY; CREATE TABLE t(id INTEGER,team TEXT,value INTEGER)",
  );
  const insert = db.prepare("INSERT INTO t VALUES(?,?,?)");
  for (const r of workerData.rows) insert.run(...r);
  if (workerData.teams) {
    db.exec("CREATE TABLE teams(code TEXT PRIMARY KEY, factor INTEGER)");
    const add = db.prepare("INSERT INTO teams VALUES(?,?)");
    for (const row of workerData.teams) add.run(...row);
  }
  db.exec("PRAGMA query_only=ON");
  const allowed = new Set([
    "sum",
    "count",
    "avg",
    "min",
    "max",
    "round",
    "row_number",
    "rank",
    "dense_rank",
    "abs",
    "coalesce",
    "lower",
    "upper",
  ]);
  db.setAuthorizer((action, table, field) =>
    action === c.SQLITE_SELECT ||
    (action === c.SQLITE_READ && (table === "t" || (workerData.teams && table === "teams"))) ||
    (action === c.SQLITE_FUNCTION && allowed.has(field))
      ? c.SQLITE_OK
      : c.SQLITE_DENY,
  );
  const sql = workerData.sql.trim().replace(/;$/, "");
  if (
    !/^select\s/i.test(sql) ||
    sql.length > 3000 ||
    /;|--|\/\*|\b(?:with|recursive|pragma|attach|detach|vacuum|load_extension|randomblob|zeroblob)\b/i.test(
      sql,
    ) ||
    (sql.match(/\b(?:from|join)\b/gi) || []).length > 3
  )
    throw Error("Rejected query");
  const stmt = db.prepare(sql);
  stmt.setReturnArrays(true);
  const rows = [];
  for (const r of stmt.iterate()) {
    if (rows.length >= 100 || r.length > 12 || JSON.stringify(r).length > 8000)
      throw Error("Result limit");
    rows.push(r);
  }
  parentPort.postMessage({ rows });
} catch (e) {
  parentPort.postMessage({ error: e.message.slice(0, 250) });
} finally {
  db.close();
}
