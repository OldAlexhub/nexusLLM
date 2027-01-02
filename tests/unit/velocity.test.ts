import { afterEach, expect, it, vi } from "vitest";
import {
  ChatService,
  type PrepareInput,
} from "../../apps/server/src/modules/chat";
import { measure, TurnHistory } from "../../apps/studio/src/velocity";

afterEach(() => vi.unstubAllEnvs());
const start = { modelId: "m", adapterId: null, effort: "low" };
const done = { status: "complete", stats: { latencyMs: 40, ttftMs: 5 } };

it("separates visible answer receipt from server activity and ignores token estimates", () => {
  let clock = 0;
  const t = measure(() => clock);
  t.event("start", start);
  t.event("thinking", {});
  t.event("delta", { text: " \n" });
  clock = 24;
  t.event("delta", { text: "private fixture" });
  clock = 48;
  t.event("delta", { text: "more" });
  t.event("done", { ...done, stats: { ...done.stats, tokensPerSecond: 84 } });
  expect(t.result()).toEqual({
    route: JSON.stringify(["m", null, "low"]),
    first: 24,
    total: 48,
    activity: 5,
    server: 40,
  });
});
it.each([
  null,
  {},
  { ttftMs: -1, latencyMs: Infinity },
  { ttftMs: "1", latencyMs: NaN },
])("omits bad stats %j", (stats) => {
  const t = measure();
  t.event("start", start);
  t.event("delta", { text: "x" });
  t.event("done", { status: "complete", stats });
  expect(t.result()).toMatchObject({ activity: undefined, server: undefined });
});
it("fails closed on synthetic, cancelled, broken, incomplete and stale frames", () => {
  for (const [kind, data] of [
    ["error", {}],
    ["done", { status: "failed" }],
    ["done", { status: "cancelled" }],
    ["delta", null],
    ["delta", { text: 3 }],
    ["start", start],
    ["done", done],
  ] as const) {
    const t = measure();
    t.event("start", start);
    t.event("delta", { text: "x" });
    t.event(kind, data);
    t.event("done", done);
    expect(t.result()).toBeUndefined();
  }
  for (const data of [null, {}, { ...start, skill: "direct" }]) {
    const t = measure();
    t.event("start", data);
    t.event("delta", { text: "x" });
    t.event("done", done);
    expect(t.result()).toBeUndefined();
  }
  const t = measure();
  t.event("start", start);
  t.event("delta", { text: " " });
  t.event("done", done);
  expect(t.result()).toBeUndefined();
});
it("isolates requests, switches, routes and workspace instances", () => {
  const h = new TurnHistory();
  expect(h.begin(false, false)).toBeUndefined();
  function complete(history: TurnHistory, modelId = "m", compare = true) {
    const t = history.begin(!compare, compare)!;
    t.event("start", { ...start, modelId });
    t.event("delta", { text: "x" });
    t.event("done", done);
    return t;
  }
  const stale = complete(h);
  h.reset();
  expect(h.finish(stale, true)).toBeUndefined();
  const aborted = complete(h);
  h.discard(aborted);
  expect(aborted.result()).toBeUndefined();
  expect(h.finish(aborted, true)).toBeUndefined();
  const old = complete(h);
  const current = complete(h);
  expect(h.finish(old, true)).toBeUndefined();
  expect(h.finish(current, true)?.previous).toBeUndefined();
  expect(h.finish(complete(h), true)?.previous).toBeDefined();
  expect(h.finish(complete(h, "next"), true)?.previous).toBeUndefined();
  const other = new TurnHistory();
  expect(other.finish(complete(other, "next"), true)?.previous).toBeUndefined();
  expect(h.finish(complete(h, "next", false), false)?.previous).toBeUndefined();
  expect(h.finish(complete(h, "next"), true)?.previous).toBeUndefined();
});

// Exercise the actual preparation path. The lease exposes only its context budget.
async function prepare(
  flag: string,
  size = 0,
  personalStudio = true,
  label = "one",
  fileSize = 0,
) {
  vi.stubEnv("NEXUS_VELOCITY_FRAGMENTS", flag);
  let reads = 0,
    serializations = 0;
  const memory = {
    id: "a",
    content: label,
    category: "goal",
    createdAt: "2026-01-01",
    details: {
      toJSON() {
        serializations++;
        return { goal: label };
      },
    },
  };
  const service = new ChatService(
    ...([
      {},
      {
        pool: {
          status: () => [],
          acquire: async () => ({ ctxPerSlot: 8192, release() {} }),
        },
      },
      {
        defaultModel: async () => ({ name: "mock", id: "m", capabilities: [] }),
        workerModel: () => ({}),
      },
      {},
      { retrieve: async () => [memory], revalidate: async () => [memory] },
      {},
    ] as unknown as ConstructorParameters<typeof ChatService>),
  );
  const reference = { title: "article", documentId: "doc", version: 1 };
  const input = {
    tenantId: "tenant",
    config: null,
    personalStudio,
    history: [{ role: "user", content: "fixture" }],
    query: "fixture",
    maxTokens: 128,
    memoryAccess: { userId: "u" },
    signal: new AbortController().signal,
    references: [
      {
        ...reference,
        kbId: "attachment",
        get text() {
          reads++;
          return label + " file" + "!".repeat(fileSize);
        },
      },
      { ...reference, kbId: "kb", text: "source" + "!".repeat(size) },
    ],
  } as unknown as PrepareInput;
  const p = await service.prepare(input);
  return {
    reads,
    serializations,
    bytes: JSON.stringify([p.params, p.citations, p.droppedMessages]),
  };
}
it("avoids unchanged attachment reads and memory serialization with identical messages", async () => {
  const off = await prepare("0"),
    on = await prepare("1");
  expect(on.bytes).toEqual(off.bytes);
  expect(on.bytes).toContain("one file");
  expect([off.reads, on.reads]).toEqual([7, 3]);
  expect([off.serializations, on.serializations]).toEqual([4, 1]);
  expect(await prepare("true")).toEqual(off);
  expect(await prepare("1", 0, false)).toEqual(await prepare("0", 0, false));
  expect((await prepare("1", 0, true, "two")).bytes).not.toContain("one file");
});
it("invalidates trimmed sources and memories and keeps oversize refusal", async () => {
  const off = await prepare("0", 50000),
    on = await prepare("1", 50000);
  expect(on.bytes).toEqual(off.bytes);
  expect(on.bytes).not.toContain("!!!!");
  expect(on.bytes).not.toContain("- one [");
  expect(on.bytes).not.toContain("reported 2026-01-01");
  for (const flag of ["0", "1"])
    await expect(prepare(flag, 0, true, "one", 50000)).rejects.toThrow(
      /attached files/,
    );
});
