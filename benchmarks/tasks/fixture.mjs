import { testContext } from "../../tests/helpers.ts";
import { setTimeout as wait } from "node:timers/promises";
export const transit =
  "provider,period,scheduled_hours,actual_hours,completed_trips,on_time_pct,revenue,complaints,vehicle_availability_pct\nNorth,2026-01,100,98,490,94,9800,2,96\nNorth,2026-02,100,80,360,75,7200,12,78\nSouth,2026-01,120,110,550,88,11000,6,89\nSouth,2026-02,120,119,595,97,11900,3,98\n";
export async function fixture(options = {}) {
  if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
    throw Error("Isolated database required");
  const env = await testContext(options),
    { ctx } = env;
  const t = (await ctx.tenants.create("Synthetic assignments")).id;
  const u = (
    await ctx.identity.createUser({
      username: "fixture",
      displayName: "Synthetic",
      password: "isolated research test phrase",
      platformRole: "owner",
    })
  ).id;
  const c = (
    await ctx.chat.createConversation(t, u, { title: "Synthetic workload" })
  ).id;
  const add = async (name, body) =>
    (await ctx.attachments.add(t, u, c, name, Buffer.from(body))).id;
  const data = await add("transit.csv", transit);
  const spec = {
    objective:
      "Compare transit providers and investigate performance deterioration. Create a chart and spreadsheet.",
    conversationId: c,
    files: [data],
  };
  ctx.jobs.start(50);
  await ctx.jobs.tick();
  return {
    env,
    ctx,
    t,
    u,
    c,
    add,
    spec,
    create: async (s) => ctx.assignments.create(t, u, s),
    until: async (id, status = "completed", ms = 60000) =>
      until(ctx, t, u, id, status, ms),
  };
}
export async function until(ctx, t, u, id, status = "completed", ms = 60000) {
  const start = Date.now();
  do {
    await ctx.assignments.due();
    const r = await ctx.assignments.require(t, u, id);
    if (typeof status === "function" ? status(r) : r.status === status)
      return r;
    if (
      ["failed", "partially completed", "cancelled", "expired"].includes(
        r.status,
      )
    )
      throw Error(
        JSON.stringify([
          r.status,
          r.data.outcome,
          r.data.nodes.map((n) => [n.id, n.state, n.error]),
        ]),
      );
    await wait(50);
  } while (Date.now() - start < ms);
  throw Error(
    JSON.stringify(await ctx.assignments.require(t, u, id)).slice(0, 1600),
  );
}
