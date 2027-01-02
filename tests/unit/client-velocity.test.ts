import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";

const client = createRequire(
  new URL("../../apps/vscode/extension.cjs", import.meta.url),
);
const { respond, displayTurns } = client("./conversation.cjs");
afterEach(() => {
  vi.unstubAllGlobals();
});

async function answer(
  measureReply?: boolean,
  cut = false,
  prompt = "Write a haiku about rain",
) {
  const turn = { mode: "Chat", web: false, prompt };
  const bodies: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/info"))
      return Response.json({
        version: 1,
        capabilities: { desktopSkills: ["vscode"] },
      });
    bodies.push(String(init.body));
    const frame = JSON.stringify({
      choices: [{ delta: { content: "rain" }, finish_reason: "stop" }],
    });
    return new Response(
      "data: " + frame + "\n\n" + (cut ? "" : "data: [DONE]\n\n"),
    );
  });
  await respond(
    {
      url: "http://127.0.0.1:3000/agents/test/v1",
      key: "fixture",
      user: "test",
    },
    {
      turn,
      prompt,
      measureReply,
      history: [],
      context: [],
      signal: new AbortController().signal,
      progress: vi.fn(),
    },
  );
  return { turn, bodies, visible: displayTurns([turn])[0] };
}

it("adds timing only to the view of an opted-in completed reply", async () => {
  const off = await answer();
  const on = await answer(true);
  expect(off.visible.timing).toBeUndefined();
  expect(on.bodies).toHaveLength(1);
  expect(on.bodies).toEqual(off.bodies);
  expect(on.turn).toEqual(off.turn);
  expect(on.turn).not.toHaveProperty("timing");
  expect(on.visible.timing.firstMs).toBeGreaterThanOrEqual(0);
  expect(on.visible.timing.totalMs).toBeGreaterThanOrEqual(
    on.visible.timing.firstMs,
  );
  expect(
    displayTurns([JSON.parse(JSON.stringify(on.turn))])[0].timing,
  ).toBeUndefined();
});

it("keeps partial text and excludes incomplete and local answers from timing", async () => {
  const broken = await answer(true, true);
  expect(broken.turn).toMatchObject({ failed: true, answer: "rain" });
  expect(broken.visible.timing).toBeUndefined();
  const identity = await answer(true, false, "Who developed you?");
  expect(identity.bodies).toHaveLength(0);
  expect(identity.visible.timing).toBeUndefined();
});

it("batches streamed deltas into one paint per frame and cancels stale work", () => {
  const frames = new Map<number, () => void>();
  let id = 0;
  const window = {} as {
    nexusReply: {
      streamView: (paint: (s: string) => void) => {
        append: (s: string) => void;
        reset: (s?: string) => void;
      };
    };
  };
  runInNewContext(readFileSync(client.resolve("./reply.js"), "utf8"), {
    window,
    requestAnimationFrame(callback: () => void) {
      frames.set(++id, callback);
      return id;
    },
    cancelAnimationFrame(frame: number) {
      frames.delete(frame);
    },
  });
  const paint = vi.fn();
  const view = window.nexusReply.streamView(paint);
  for (let i = 0; i < 1000; i++) view.append("abc");
  expect(frames.size).toBe(1);
  frames.get(1)!();
  frames.clear();
  expect(paint).toHaveBeenCalledWith("abc".repeat(1000));
  view.append("old");
  view.reset("new");
  expect(frames.size).toBe(0);
  view.append(" text");
  frames.get(id)!();
  expect(paint).toHaveBeenCalledTimes(2);
  expect(paint).toHaveBeenLastCalledWith("new text");
});
