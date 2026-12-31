import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { registerNvnm } from "../../apps/server/src/http/routes/studio-nvnm.ts";
test("only an authenticated owner can read NVNM, no execution by default", async () => {
  delete process.env.NXLLM_NVNM_ENABLED;
  const app = Fastify();
  app.register(cookie);
  app.setErrorHandler((err, req, reply) =>
    reply.code(err.status || 500).send({ error: err.message }),
  );
  let role = null;
  registerNvnm(app, {
    identity: { resolveSession: async () => role && { platformRole: role } },
  });
  const request = (payload, header = "studio") =>
    app.inject({
      method: "POST",
      url: "/api/studio/nvnm",
      headers: { "x-nexus-llm": header },
      payload,
    });
  try {
    assert.equal((await request({ op: "view" })).statusCode, 401);
    role = "member";
    assert.equal((await request({ op: "view" })).statusCode, 403);
    role = "owner";
    assert.equal((await request({ op: "view" }, "other")).statusCode, 403);
    assert.equal(
      (await request({ op: "start", command: "other" })).statusCode,
      400,
    );
    for (const op of ["start", "pause", "resume", "cancel"])
      assert.equal((await request({ op })).statusCode, 403);
    const result = await request({ op: "view" });
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().enabled, false);
    assert.equal(result.json().historical, true);
    assert.equal(result.json().active, false);
    assert.equal(result.json().phase15.local, null);
    assert.equal(result.json().phase15.archive.host, "MOHAMEDGAD");
    assert.match(result.headers["cache-control"], /no-store/);
  } finally {
    await app.close();
  }
});
