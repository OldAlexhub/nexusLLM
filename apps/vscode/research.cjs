// This decision is made before any files, tool output or previous messages are attached.
// For inferred coding lookups construct the public query from a fixed vocabulary.
function declinesWeb(text) {
  return /\b(?:offline|no (?:web|search|internet)|(?:do not|don['’]t|never|without) (?:use |using )?(?:the )?(?:web|internet|brows\w*|search\w*|look\w* up)|local only|no external)\b/i.test(
    text,
  );
}
function webQuery(raw) {
  if (typeof raw !== "string" || /[\r\n]/.test(raw) || declinesWeb(raw)) return;
  const text = raw
    .trim()
    .replace(
      /^(?:(?:hi|hey|hello)(?: nexus)?[,\s]+|(?:can|could|would) you |please |nexus[,\s]+)+/i,
      "",
    );
  if (
    /\b(?:my (?:pc|computer|local|files?)|in (?:this|my|our) (?:repo|code|project|folder|workspace)|internal (?:docs|wiki)|private (?:data|code)|local files)\b/i.test(
      text,
    ) &&
    !/^(?:search|browse) (?:the )?web\b/i.test(text)
  )
    return;
  const entity = ownership(text);
  if (entity)
    return {
      query:
        entity +
        " " +
        (/found|started/i.test(text) ? "founder" : "owner") +
        " official",
      explicit: false,
    };
  const direct =
    text.match(
      /^(?:(?:search|browse|check|look up|find)(?: on)? (?:the )?(?:web|internet|online)|web search|google|look up online|research online|look up|search for|research|ابحث عن)(?:\s+for)?[:\s]+(.+)$/i,
    ) ||
    text.match(
      /^(?:search|look up|find|research) (.+?) (?:on (?:the )?(?:internet|web)|online)[?.!]*$/i,
    );
  if (
    /^search for .*(?:\.[cm]?[jt]sx?|\.py|\.txt|\.json|\.pdf|\.html?)$/i.test(
      text,
    )
  )
    return;
  if (direct) {
    const query = direct[1]
      .split(
        /,?\s+(?:and then|then|and)\s+(?=(?:build|implement|create|fix|update|make|write|edit|refactor|develop|apply|use)\b)/i,
      )[0]
      .trim();
    if (
      query &&
      query.length <= 500 &&
      !sensitive(query) &&
      !/^(?:this|my|our|the) (?:repo|project|workspace|files?|code)\b/i.test(
        query,
      )
    )
      return { query, explicit: true };
    return;
  }
  if (
    /\b(?:current|latest|newest|release notes|deprecated|deprecations|migration guide|official|documentation|docs|up.to.date|breaking changes|stable version|changelog|recent|today|new version)\b|أحدث|آخر إصدار/i.test(
      text,
    )
  ) {
    const tech = [
      "React Native",
      "React",
      "Next.js",
      "NextJS",
      "Node.js",
      "NodeJS",
      "TypeScript",
      "JavaScript",
      "Python",
      "Django",
      "FastAPI",
      "Flask",
      "Vue",
      "Angular",
      "Tailwind",
      "Vite",
      "Electron",
      "Playwright",
      "npm",
      "PostgreSQL",
      "SQLite",
      "Rust",
      "Golang",
      "Docker",
      "Kubernetes",
      "VS Code",
      "Three.js",
      "WebGL",
      "Svelte",
      "Express",
      "Prisma",
      "Vitest",
      "PyTorch",
      "llama.cpp",
      "OpenAI",
      "Anthropic",
      "Claude Code",
      "Codex",
      "CUDA",
      "Qwen",
      "Ollama",
      "Flutter",
      "Supabase",
      "Redis",
      "Laravel",
      "Spring Boot",
      ".NET",
    ];
    const topics = tech
      .filter((k) =>
        new RegExp(
          "(?<![\\w.-])" + k.replaceAll(".", "\\.") + "(?![\\w-])",
          "i",
        ).test(text),
      )
      .slice(0, 3);
    const terms = [
      "release notes",
      "migration",
      "breaking changes",
      "API",
      "hooks",
      "routing",
      "installation",
      "deprecations",
      "streaming",
      "authentication",
      "configuration",
      "stable version",
      "pricing",
      "compatibility",
    ];
    if (topics.length)
      return {
        query: [
          ...topics,
          ...terms.filter((k) => new RegExp("\\b" + k + "\\b", "i").test(text)),
          "latest official documentation",
        ].join(" "),
        explicit: false,
      };
  }
  // Full names and explicitly named organizations, excluding conversational references.
  const person = text.match(
    /^(?:who is|who['’]s) ([\p{L}][\p{L}.'’-]+(?: [\p{L}][\p{L}.'’-]+){1,4})\s*[?.!]*$/iu,
  );
  if (
    person &&
    !sensitive(text) &&
    !/\b(?:a|an|the|you|your|this|that|it|behind|my|our|me|nexus|private|client|customer|project|team|repo|account|working|responsible|using|here|in|on|at|for|with|to|from|of)\b/i.test(
      person[1],
    ) &&
    person[1].split(" ").every((w) => /^\p{Lu}/u.test(w))
  )
    return { query: text, explicit: false };
  // Public officeholders, executives and product release dates need current sources.
  if (
    !sensitive(text) &&
    !/\b(?:my|our|this|your|private|internal|project|repo|local|company directory)\b/i.test(
      text,
    ) &&
    /^(?:who(?: is|['’]s) (?:the )?(?:current )?(?:ceo|president|chairman|prime minister|chief executive|governor) of |(?:when (?:did|was|will) |what is the release date of )(?=.+(?:launch|released?|come out|publish))|where is (?=.+(?:based|headquartered)))[\p{L}\d &'.,-]{2,95}\s*[?!.]*$/iu.test(
      text,
    )
  )
    return { query: text, explicit: false };
  // Standalone public questions only. Do not forward private coding instructions.
  if (
    !sensitive(text) &&
    text.length < 180 &&
    !/\b(?:my|our|repo|project|codebase|file|workspace|customer|client|company|internal|private|local|account|build|implement|edit|fix|change|update)\b/i.test(
      text,
    ) &&
    /^(?:what(?:'s| is| are)|who (?:is|won)|when (?:is|was)|how much|find|show me|check|weather|latest news|current price|أخبار|الطقس)/i.test(
      text,
    ) &&
    /\b(?:latest|newest|today|yesterday|weather|current|news|now|forecast|exchange rate|price|release date|recent|live|this week)\b|اليوم|الطقس/i.test(
      text,
    )
  )
    return { query: text, explicit: false };
}
function sensitive(text) {
  return /[\\/@=\x60{}<>]|[A-Za-z0-9_-]{32}|\b(?:api[ _-]?key|password|secret|token|bearer|credential|localhost|authorization|private key)\b|\b\d{1,3}(?:\.\d{1,3}){3}\b/i.test(
    text,
  );
}

function ownership(raw) {
  const text = raw
    .trim()
    .replace(/[?.!\s]+$/, "")
    .replace(/^(?:and |so |tell me |please |can you tell me )+/i, "");
  const match = text.match(
    /^(?:who (?:owns|runs|founded|started|is behind)|who['’]s behind|(?:who(?: is|['’]s) )?(?:the )?(?:owner|founder) of) (.{2,75})$/i,
  );
  if (
    !match ||
    sensitive(match[1]) ||
    !/^[\p{L}][\p{L}\d .,&'’-]*$/u.test(match[1]) ||
    /\b(?:i|me|you|it|that|this|them|they|his|her|us|our|my|your|repo|repository|project|branch|code|commit|file|folder|workspace|ticket|issue|customer|client|internal|private|local|account|domain|email|server|database|and then)\b/i.test(
      match[1],
    )
  )
    return;
  return match[1];
}
function organization(raw, previous) {
  const follow =
    /^(?:and )?who (?:owns|runs|founded|is behind) (?:it|that company|the company|them)\s*[?.!]*$/i.test(
      raw.trim(),
    ) &&
    /\bold alex hub\b/i.test(previous || "") &&
    /(?:Nexus LLM application|founder and owner of Old Alex Hub|built NEXUS at Old Alex Hub)/i.test(
      previous,
    );
  const name = follow ? "Old Alex Hub" : ownership(raw);
  if (!name || !/^old\s*alex(?:\s*hub)?(?:,?\s*llc)?$/i.test(name)) return;
  return {
    text: "Mohamed Gad is the founder and owner of Old Alex Hub, LLC [1]. Old Alex Hub developed the Nexus LLM application. The Qwen team developed Qwen2.5 [2].",
    sources: [
      {
        title: "Mohamed Gad · Old Alex Hub",
        url: "https://www.mohamedgad.com/oldalexhub",
        excerpt: "Mohamed Gad, founder and owner of Old Alex Hub LLC.",
      },
      {
        title: "Qwen2.5-0.5B-Instruct model card",
        url: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct",
        excerpt: "Qwen2.5-0.5B-Instruct is published by Qwen.",
      },
    ],
  };
}
module.exports = { webQuery, organization, declinesWeb };
