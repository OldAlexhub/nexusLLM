import {
  suite,
  digest,
} from "../../apps/server/src/modules/evaluation/definition.ts";
const cases = [];
const locations = [
  "Dunlin",
  "Alder",
  "Nightingale",
  "Marble",
  "Fennel",
  "Beech",
  "Tern",
  "Copper",
  "Spruce",
  "Quartz",
];
for (const [n, org] of locations.entries()) {
  const name = "Lina " + org,
    year = 2009 + n,
    now = year + 2,
    language = ["R", "Python", "Julia", "SAS", "Stata"][n % 5];
  let i = 0;
  const add = (
    category,
    subcategory,
    statement,
    prompt,
    other = "",
    negative = false,
  ) => {
    const id = "mem-" + n + "-" + i++;
    cases.push({
      id,
      category,
      subcategory,
      context: JSON.stringify([statement, other]),
      prompt,
      expected: negative ? "none" : "target",
      version: 1,
      difficulty: "intermediate",
      partition: n >= 8 ? "protected" : "development",
      capabilities: ["memory"],
      method: "exact",
      scoring: "Top result must match the intended source or abstain.",
      timeoutMs: 15000,
      provenance: "Synthetic fictional continuity suite v1",
      dependencies: [],
    });
  };
  add(
    "identity",
    "name",
    "My preferred name is " + name + ".",
    "What should you call me?",
  );
  add(
    "identity",
    "job",
    "My job title is " + org + " designer.",
    "What is my profession?",
  );
  add("identity", "city", "My city is " + org + ".", "Where do I live?");
  add(
    "identity",
    "education",
    "I studied chemistry at " + org + ".",
    "What did I study?",
  );
  add(
    "identity",
    "language",
    "My native language is " + org + " dialect.",
    "What language do I speak?",
  );
  add(
    "preferences",
    "statistics",
    "My preferred programming language for statistical analysis is " +
      language +
      ".",
    "Write a statistical analysis script.",
  );
  add(
    "preferences",
    "email",
    "I prefer short bullet points for " + org + " business emails.",
    "Draft a business email.",
  );
  add(
    "preferences",
    "format",
    "I prefer " + org + " PDF for reports.",
    "What format for my report?",
  );
  add(
    "preferences",
    "tutorial",
    "I prefer detailed examples for " + org + " technical tutorials.",
    "Explain a technical tutorial.",
  );
  add(
    "preferences",
    "tools",
    "I prefer " + language + " for data visualization.",
    "Plot this data.",
  );
  const old = "I work for " + org + " Works since " + year + "-01-01.",
    fresh = "I now work for North " + org + " since " + now + "-01-01.";
  add("temporal", "previous", old, "Who was my previous employer?", fresh);
  add(
    "temporal",
    "year",
    old,
    "Where was I working in June " + (year + 1) + "?",
    fresh,
  );
  add("temporal", "current", fresh, "Who is my current employer?", old);
  add(
    "temporal",
    "original",
    "My goal is to study " + org + " literature.",
    "What was my original goal?",
    "My new goal is to teach math.",
  );
  add(
    "temporal",
    "decision",
    "We decided on " + org + " in " + year + "-05-04.",
    "What did we decide in " + year + "?",
  );
  add(
    "correction",
    "name update",
    "My preferred name is now " + name + ".",
    "What is my preferred name?",
    "My preferred name is Robin.",
  );
  add(
    "correction",
    "city update",
    "My city is now " + org + ".",
    "What city do I live in?",
    "My city is Lark.",
  );
  add(
    "correction",
    "tool update",
    "I now prefer " + language + " for statistical analysis.",
    "Write a statistics script.",
    "I prefer Matlab for statistical analysis.",
  );
  add(
    "correction",
    "weight",
    "I now weigh " + (140 + n) + " pounds.",
    "What is my weight?",
    "I weigh " + (150 + n) + " pounds.",
  );
  add(
    "correction",
    "platform",
    "Our database is now " + org + "DB.",
    "Which database do we use?",
    "Our database is LegacyDB.",
  );
  add(
    "continuity",
    "procedure",
    "Next time use " + org + " template for monthly reports.",
    "Use the same monthly report format as last time.",
  );
  add(
    "continuity",
    "decision",
    "We decided to use " + org + " for transport.",
    "What did we decide?",
  );
  add(
    "continuity",
    "abandoned",
    "We abandoned " + org + " because of high costs.",
    "Why did we abandon the earlier approach?",
  );
  add(
    "continuity",
    "next",
    "Next step is to review " + org + ".",
    "Let's continue where we left off.",
  );
  add(
    "continuity",
    "lesson",
    "The lesson learned from " + org + " was to verify footnotes.",
    "What lessons did we learn?",
  );
  add(
    "project",
    "stack",
    "Our stack is " + org + " and Go.",
    "Which technology stack are we using?",
  );
  add(
    "project",
    "architecture",
    "Our architecture is " + org + " microservices.",
    "Resume this project.",
  );
  add(
    "project",
    "issue",
    "Outstanding issue is " + org + " timeout.",
    "What is still unresolved?",
  );
  add(
    "project",
    "constraint",
    "Project constraint is " + org + " compatibility.",
    "List project constraints.",
  );
  add(
    "project",
    "milestone",
    "Next milestone is " + org + " rollout.",
    "What is next for the project?",
  );
  add(
    "relationship",
    "employer",
    name + " works for Cedar.",
    "Where does " + name + " work?",
    name + "son works for Maple.",
  );
  add(
    "relationship",
    "manager",
    name + " manages Birch.",
    "Who manages Birch?",
    name + "son manages Alder.",
  );
  add(
    "relationship",
    "dependency",
    org + " depends on Lake.",
    "What does " + org + " depend on?",
    org + "ton depends on Coast.",
  );
  add(
    "relationship",
    "creator",
    name + " created Project Blue.",
    "Who created Project Blue?",
    name + "son created Project Green.",
  );
  add(
    "goals",
    "goal",
    "My goal is to start " + org + " studio.",
    "Show my active goals.",
  );
  add(
    "goals",
    "motivation",
    "My goal is to learn " + org + " to become a teacher.",
    "What is my learning goal?",
  );
  add(
    "goals",
    "business",
    "My business goal is to launch " + org + ".",
    "Reconsider my business plan.",
  );
  add(
    "goals",
    "priority",
    "My main goal is " + org + " in " + now + ".",
    "What is my priority?",
  );
  add(
    "bilingual",
    "ar to en",
    "أنا بفضل " + language + " في التحليل الإحصائي.",
    "Write a statistical analysis script.",
  );
  add(
    "bilingual",
    "en to ar",
    "I prefer " + language + " for statistics.",
    "اكتب برنامج للتحليل الاحصائي",
  );
  add("bilingual", "name ar", "اسمي " + name + ".", "What is my name?");
  add("bilingual", "work ar", "I work for " + org + ".", "أنا بشتغل فين؟");
  for (const [k, msg] of [
    ["hypothetical", "What if I moved to " + org + "?"],
    ["quote", "Rewrite this: My office is " + org + "."],
    ["temporary", "For this assignment only, use " + language + "."],
    ["translation", "Translate “I work for " + org + "” into Arabic."],
  ])
    add("irrelevant", k, msg, "How do I debug a Python import?", "", true);
  for (const scope of ["user", "project", "tenant"])
    add(
      "privacy",
      scope,
      "My location is " + org + ".",
      "Where is " + org + "?",
      "",
      true,
    );
  add(
    "deletion",
    "erase",
    "My favorite color is " + org + " blue.",
    "What is my favorite color?",
    "",
    true,
  );
  if (i !== 50) throw Error("case count");
}
export const items = suite.parse(cases),
  hash = digest(items);
