import { createRequire } from "node:module";
import { afterEach, it, expect, vi } from "vitest";
const load = createRequire(import.meta.url);
const { appendTurn, recent, respond, recordUsage } = load(
  "../../apps/vscode/conversation.cjs",
);
afterEach(() => vi.unstubAllGlobals());
function chat(chunks: (string | Error)[]) {
  const calls: any[] = [];
  const turn: any = { mode: "Chat", answer: "" };
  vi.stubGlobal("fetch", async (url: string, opt: any) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    calls.push(JSON.parse(opt.body));
    const item = chunks.shift();
    if (item instanceof Error) throw item;
    if (item === undefined) throw Error("Unexpected retry");
    const frame = {
      choices: [
        {
          delta: { content: item },
          finish_reason: chunks.length ? "length" : "stop",
        },
      ],
    };
    return new Response(
      "data: " +
        JSON.stringify(frame) +
        "\n\ndata: " +
        JSON.stringify({ usage: { prompt_tokens: 5, completion_tokens: 3 } }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  const run = () =>
    respond(
      {
        url: "https://example.com/agents/dev/v1",
        key: "fixture",
        user: "test",
        onUsage: (u: any) => recordUsage(turn, u),
      },
      {
        turn,
        prompt: "Explain the design",
        context: [],
        history: [],
        signal: AbortSignal.timeout(3000),
        emit: () => {},
        progress: vi.fn(),
      },
    );
  return { turn, calls, run };
}
it("continues beyond three segments without replaying editor tools and meters each segment", async () => {
  const { run, calls, turn } = chat([
    "part one.",
    "part two.",
    "part three.",
    "part four.",
    "part five.",
    "done.",
  ]);
  expect(await run()).toBe(
    "part one.part two.part three.part four.part five.done.",
  );
  expect(calls).toHaveLength(6);
  expect(calls.every((x) => x.max_tokens === undefined)).toBe(true);
  expect(
    calls
      .slice(1)
      .every((x) => x.nexus_editor === "selection" && !x.nexus_skill),
  ).toBe(true);
  expect(turn.usage).toEqual({ input: 30, output: 18 });
});
it("preserves partial text on network failure and stops a repeating continuation", async () => {
  for (const next of [Error("disconnected"), "same"]) {
    const { run, calls, turn } = chat(["same", next, "never"]);
    expect(await run()).toBe("same");
    expect(turn.failed).toBe(true);
    expect(turn.interruption).toBeTruthy();
    expect(calls).toHaveLength(2);
  }
});
it("keeps long-thread goals, latest work and excludes private turns from compaction", () => {
  const t: any = { turns: [] };
  for (let i = 0; i < 49; i++)
    appendTurn(t, {
      prompt: "build app " + i,
      answer: "Step " + i + " " + "work ".repeat(350),
      local: i === 1,
      failed: i === 2,
    });
  const report = vi.fn();
  const out = recent(t.turns, report, t.compact);
  expect(report).toHaveBeenCalled();
  expect(out[0].content).toContain("build app 0");
  expect(out[0].content).not.toMatch(/build app [12]"/);
  expect(out.at(-1).content).toContain("Step 48");
  expect(JSON.stringify(out).length).toBeLessThan(15000);
});
