import { expect, it } from "vitest";
import { VoiceTurn, spokenText } from "../../apps/studio/src/voice-turn";
import { extractRememberRequest } from "../../apps/server/src/modules/memory";
import { relativeChangeEvidence } from "../../apps/server/src/modules/reasoning/calculator";

it("grounds relative change in local arithmetic and skips ambiguous comparisons", () => {
  expect(
    relativeChangeEvidence("A fall from 80 tickets to 60 is 10 percent?"),
  ).toContain("25% decrease");
  expect(
    relativeChangeEvidence("Percentage change from 1.5 to 2.25?"),
  ).toContain("50% increase");
  expect(relativeChangeEvidence("From 96 to 96, what percent?")).toContain(
    "0% change",
  );
  for (const question of [
    "From 0 to 25, what percent increase?",
    "Is going from 1 million to 3 billion a 200% increase?",
    "Compare from 10 to 20 and from 3 to 6 in percent.",
    "From 20 to 25,000, what percent?",
    "From 1 to 2, what changed?",
    "What percentage change from 4% to 6%?",
  ])
    expect(relativeChangeEvidence(question)).toBe("");
});
it("discards silence and short sounds, keeps a bounded lead-in and sends one turn per pause", () => {
  const t = new VoiceTurn(),
    silent = new Float32Array(320),
    voiced = new Float32Array(320).fill(0.25);
  for (let i = 0; i < 5000; i++)
    if (t.push(silent)) throw Error("Unexpected turn");
  for (let i = 0; i < 5; i++) t.push(voiced);
  for (let i = 0; i < 100; i++) expect(t.push(silent)).toBeUndefined();
  for (let i = 0; i < 25; i++) expect(t.push(voiced)).toBeUndefined();
  for (let i = 0; i < 41; i++) expect(t.push(silent)).toBeUndefined();
  expect(t.push(silent)?.length).toBe((15 + 21 + 42) * 320);
  expect(t.started).toBe(false);
});
it("leaves references and long source material in chat", () => {
  expect(
    spokenText(
      "**Read** [here](https://example.com) [2].\n\nSources and retrieved evidence:\nhttps://example.com",
    ),
  ).toBe("Read here.");
  expect(spokenText("Hello. " + "long ".repeat(180))).toBe(
    "Hello. You can read the rest in chat.",
  );
});
it("distinguishes a request to save from a question", () => {
  expect(
    extractRememberRequest("Nexus, please remember my car is green."),
  ).toBe("my car is green.");
  expect(extractRememberRequest("Remember when we last talked?")).toBeNull();
  expect(extractRememberRequest("Remember to call me")).toBeNull();
});
