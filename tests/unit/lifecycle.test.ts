import {
  planTools,
  requestsR,
} from "../../apps/server/src/modules/orchestration/tools";
import { classify } from "../../apps/server/src/modules/orchestration/classify";
import { describe, it, expect } from "vitest";
import {
  allowed,
  policy,
  campaign,
  rank,
  remedy,
  intent,
  local,
  type Work,
} from "../../apps/server/src/modules/lifecycle/plan";
import { classifyFailure } from "../../apps/server/src/modules/automation/assignments";
import { AppError } from "../../apps/server/src/modules/shared";
import type { Node } from "../../apps/server/src/modules/automation/plan";
const now = Date.parse("2026-03-08T06:35:00Z");
const p = policy.parse({
  mode: "auto",
  manage: ["learning", "training", "assignments"],
  zone: "America/New_York",
  windows: [{ areas: ["learning"], days: [6], start: "22:00", end: "03:00" }],
});
const idle = {
  cpu: 5,
  freeMB: 7000,
  diskMB: 9000,
  workerQueue: 0,
  busy: false,
  active: 0,
};
describe("local decision boundaries", () => {
  it("requires explicit authorization, valid dates and a real time zone", () => {
    expect(allowed(policy.parse({}), "training", now)).toBe(false);
    expect(allowed(p, "evaluation", now)).toBe(false);
    for (const bad of [
      { zone: "not a zone" },
      { blackout: ["2026-02-30"] },
      { windows: [{ start: "25:01" }] },
      { mode: "auto", consent: true },
      { programs: ["../x"] },
    ]) {
      expect(policy.safeParse(bad).success).toBe(false);
    }
  });
  it("handles overnight shifts, spring gaps, repeated hours, blackout days and dated overrides", () => {
    expect(local(now, p.zone).time).toBe("01:35");
    expect(allowed(p, "learning", now)).toBe(true);
    expect(allowed(p, "learning", now + 25 * 60000)).toBe(false);
    expect(allowed({ ...p, blackout: ["2026-03-08"] }, "learning", now)).toBe(
      false,
    );
    expect(
      allowed(
        { ...p, windows: [{ ...p.windows[0]!, dates: ["2026-03-08"] }] },
        "learning",
        now,
      ),
    ).toBe(false);
    for (const hour of ["05", "06"])
      expect(
        allowed(p, "learning", Date.parse("2026-11-01T" + hour + ":30Z")),
      ).toBe(true);
  });
  it("defers heavy work for foreground demand, storage and resource reserves", () => {
    const jobs: Work[] = [
      { area: "training", since: now - 86400000, reason: "test" },
      { area: "assignments", priority: 2, since: now, reason: "urgent" },
    ];
    expect(rank(p, jobs, idle, now)[0]?.area).toBe("assignments");
    for (const load of [
      { cpu: 92 },
      { gpu: { use: 95 } },
      { busy: true },
      { active: 1 },
      { diskMB: 12 },
      { workerQueue: 4 },
      { freeMB: 700 },
    ])
      expect(rank(p, jobs, { ...idle, ...load }, now)[1]?.blocked).toBeTruthy();
    expect(rank({ ...p, lowPower: true }, jobs, idle, now)[1]?.blocked).toMatch(
      /Low power/,
    );
  });
  it("does not allow implicit web access, mixed-scope replay or unscheduled escalation", () => {
    for (const x of [
      { study: { request: "Study math", night: true } },
      {
        study: {
          request: "Study math",
          sources: [
            {
              kind: "web",
              name: "test",
              value: "https://example.org",
              rights: "original",
            },
          ],
        },
      },
      { study: { request: "Study math" }, minimum: 40, maximum: 30 },
      {
        study: {
          request: "Study math",
          factory: true,
          allowed: ["mathematics"],
        },
        scope: "foreign",
        training: { mode: "data", model: "x", objective: "test", config: {} },
      },
    ])
      expect(campaign.safeParse({ target: "Test", ...x }).success).toBe(false);
  });
  it("prefers targeted non-training remedies and pauses repeated failures", () => {
    expect(remedy("memory", 1)).toMatch(/memory/);
    expect(remedy("arithmetic", 1)).toMatch(/deterministic/);
    expect(remedy("retrieval", 1)).toMatch(/freshness/);
    expect(remedy("reasoning", 3)).toMatch(/Pause/);
  });
  it.each([
    ["What are you currently working on?", "activity"],
    ["What did you learn last night?", "review"],
    ["How much have you improved since installation?", "evolution"],
    ["Which areas are you weakest in?", "weakness"],
    ["Why did the last training experiment fail?", "training"],
    ["Show me the last five rejected candidates", "rejected"],
    ["Stop all background activities.", "all"],
    ["Don't stop all background activities", "unknown"],
    ["إنت بتتعلم إيه دلوقتي؟", "review"],
    ["اتحسنت قد إيه الشهر ده؟", "evolution"],
    ["وقف التدريب لحد بكرة.", "tomorrow"],
    ["عايزك تركز على البرمجة الفترة الجاية.", "campaign"],
  ])("interprets %s without performing an action", (text, target) =>
    expect(intent(text!)).toBe(target),
  );
  it("routes explicit R analysis of a spreadsheet to the authorized science runtime", () => {
    for (const text of [
      "Use R to fit y and save r-results.csv",
      "Run R on this spreadsheet",
      "R analysis of sales.csv",
      "Fit y with R",
      "Fit y in R",
      "Fit using R",
    ]) {
      expect(requestsR(text)).toBe(true);
      expect(planTools(classify(text), text, ["data.xlsx"])).toEqual([
        "science",
      ]);
    }
    expect(
      planTools(classify("Inspect sales.csv"), "Inspect sales.csv", [
        "data.xlsx",
      ]),
    ).toContain("data");
  });
  it("retries transient worker pressure without retrying malformed data or denied exports", () => {
    const n = { tool: "export" } as Node;
    expect(
      classifyFailure(
        AppError.unavailable("File creation timeout after 20 seconds."),
        n,
      )[2],
    ).toBe(true);
    expect(
      classifyFailure(
        AppError.unavailable("Two exports are already being prepared."),
        n,
      )[2],
    ).toBe(true);
    expect(classifyFailure(AppError.invalid("Too many cells"), n)[2]).toBe(
      false,
    );
    expect(classifyFailure(AppError.forbidden(), n)[2]).toBe(false);
  });
});
