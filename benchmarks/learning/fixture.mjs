import { fixture } from "../tasks/fixture.mjs";
import { randomUUID } from "node:crypto";
import { settings } from "../../apps/server/src/modules/learning/diagnosis.ts";
export async function setup() {
  const f = await fixture();
  const { ctx, t, u, c } = f;
  await ctx.automation.stop();
  const db = ctx.db,
    l = ctx.learning,
    s = [t, u, ""];
  await ctx.memory.center.configure(t, u, {
    ...(await ctx.memory.center.settings(t, u)),
    training: true,
  });
  const p = settings.parse({
    enabled: true,
    conversation: true,
    corrections: true,
    personal: true,
    project: true,
    synthetic: true,
    export: true,
    minimum: 6,
  });
  await l.configure(s, p);
  async function message(role, text, conversation = c, model = null) {
    const id = randomUUID();
    await db.run(
      "INSERT INTO messages(id,tenant_id,conversation_id,role,content,model,created_at,meta) VALUES(?,?,?,?,?,?,?,?)",
      [
        id,
        t,
        conversation,
        role,
        text,
        model,
        new Date().toISOString(),
        JSON.stringify({ labFixture: !!model }),
      ],
    );
    return id;
  }
  async function pair(q, a, fix, conv = c, model = null) {
    const request = await message("user", q, conv),
      response = await message("assistant", a, conv, model);
    const change = fix ? await message("user", fix, conv) : undefined;
    return { request, response, change };
  }
  return { ...f, s, p, l, db, pair, message };
}
