import { afterEach, expect, it } from "vitest";
import { Db, schemaMigrations } from "../../apps/server/src/modules/db";
import { tryLease } from "../../apps/server/src/modules/jobs";
import { AuditLog } from "../../apps/server/src/modules/security";
import { testDatabase } from "../database";
const open: Db[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((db) => db.close()));
});

it("serializes concurrent migrations, verifies checksums, and rolls back failed transactions", async () => {
  const { db, schema, url } = await testDatabase(false);
  const second = new Db(url, schema);
  open.push(db, second);
  const applied = await Promise.all([
    db.migrate(schemaMigrations),
    second.migrate(schemaMigrations),
  ]);
  expect(applied.flat()).toHaveLength(schemaMigrations.length);
  await expect(
    db.migrate([{ ...schemaMigrations[0]!, up: "SELECT 1" }]),
  ).rejects.toThrow(/has changed/);
  await expect(
    db.transaction(async () => {
      await db.run("INSERT INTO settings VALUES (?,?,?)", [
        "rollback",
        "true",
        new Date().toISOString(),
      ]);
      throw new Error("undo");
    }),
  ).rejects.toThrow("undo");
  expect(
    await second.get("SELECT key FROM settings WHERE key='rollback'"),
  ).toBeUndefined();
});

it("grants exactly one concurrent lease and preserves concurrent audit hash ordering", async () => {
  const { db, schema, url } = await testDatabase();
  const second = new Db(url, schema);
  open.push(db, second);
  const leases = await Promise.all([
    tryLease(db, "race", "a"),
    tryLease(second, "race", "b"),
  ]);
  expect(leases.filter(Boolean)).toHaveLength(1);
  const logs = [new AuditLog(db), new AuditLog(second)];
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      logs[i % 2]!.record({
        actor: { type: "system" },
        action: `concurrent.${i}`,
      }),
    ),
  );
  expect(await logs[0]!.verify()).toEqual({
    ok: true,
    brokenAt: null,
    count: 20,
  });
});
