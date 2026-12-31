import { readFileSync } from "node:fs";
const fixture = JSON.parse(
  readFileSync("benchmarks/reasoning/domain-training-cases.json", "utf8"),
);
const prompt = (q) => fixture.promptPrefix + q + fixture.promptSuffix;
// These replay facts and arithmetic operands are separate from the final controls.
const facts = [
  ["Name the capital of Italy. Answer with the city only.", "Rome"],
  ["Name the capital of Japan. Answer with the city only.", "Tokyo"],
  ["Name the capital of Spain. Answer with the city only.", "Madrid"],
  ["Name the capital of Germany. Answer with the city only.", "Berlin"],
  ["Give the opposite of up in one word.", "down"],
  ["Give the opposite of full in one word.", "empty"],
  ["Give the opposite of fast in one word.", "slow"],
  ["Give the opposite of day in one word.", "night"],
  ["How many minutes are in one hour? Answer with the number only.", "60"],
  ["How many hours are in one day? Answer with the number only.", "24"],
  ["How many days are in one week? Answer with the number only.", "7"],
  ["How many months are in one year? Answer with the number only.", "12"],
  ["Name the largest ocean on Earth. Answer with its name only.", "Pacific"],
  [
    "Name the star at the center of our solar system. Answer with its name only.",
    "Sun",
  ],
  ["What is the chemical symbol for oxygen? Answer with the symbol only.", "O"],
  ["What is the chemical symbol for gold? Answer with the symbol only.", "Au"],
];
const arithmetic = Array.from({ length: 32 }, (_, i) => {
  const a = i + 21,
    b = (i % 7) + 2,
    multiply = i % 2 === 0;
  return [
    `Calculate ${a} ${multiply ? "times" : "plus"} ${b}. Answer with the number only.`,
    String(multiply ? a * b : a + b),
  ];
});
const replay = [...arithmetic, ...facts].map(([prompt, response]) => ({
  prompt,
  response,
  split: "train",
  purpose: "replay",
}));
const replayValidation = [
  ["Calculate 61 plus 13. Answer with the number only.", "74"],
  ["Calculate 62 times 4. Answer with the number only.", "248"],
  ["Name the capital of Portugal. Answer with the city only.", "Lisbon"],
  ["Give the opposite of wet in one word.", "dry"],
].map(([prompt, response]) => ({
  prompt,
  response,
  split: "validation",
  purpose: "replay",
}));
const domain = fixture.policies.flatMap((p) =>
  p.train.map((q) => ({
    prompt: prompt(q),
    response: p.value,
    split: "train",
    purpose: "domain",
  })),
);
const validation = fixture.policies.map((p) => ({
  prompt: prompt(p.validation),
  response: p.value,
  split: "validation",
  purpose: "domain",
}));
const heldOut = fixture.policies.flatMap((p) =>
  p.test.map((q) => ({
    policy: p.id,
    prompt: prompt(q),
    expected: p.value,
    rule: "exact",
  })),
);
const controls = [
  ...fixture.control,
  ...[
    ["What is 17 plus 26? Reply with only the number.", "43", "number"],
    ["What is 63 divided by 7? Reply with only the number.", "9", "number"],
    ["What is 15 multiplied by 6? Reply with only the number.", "90", "number"],
    ["What is 91 minus 38? Reply with only the number.", "53", "number"],
    [
      "Name the capital of Canada. Reply with only the city name.",
      "Ottawa",
      "exact",
    ],
    ["What is the opposite of empty? Reply with one word.", "full", "exact"],
    [
      "How many sides does a hexagon have? Reply with only the number.",
      "6",
      "number",
    ],
    [
      "Which planet is closest to the Sun? Reply with only its name.",
      "Mercury",
      "exact",
    ],
  ].map(([prompt, expected, rule]) => ({ prompt, expected, rule })),
];
export {
  fixture,
  domain,
  validation,
  replay,
  replayValidation,
  heldOut,
  controls,
};
