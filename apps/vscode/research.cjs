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
      /^(?:(?:hi|hey|hello|ok|okay)(?: nexus)?[,\s]+|(?:can|could|would) you |please |nexus[,\s]+)+/i,
      "",
    );
  if (
    /\b(?:my (?:pc|computer|local|files?)|in (?:this|my|our) (?:repo|code|project|folder|workspace)|internal (?:docs|wiki)|private (?:data|code)|local files)\b/i.test(
      text,
    ) &&
    !/^(?:search|browse) (?:the )?web\b/i.test(text)
  )
    return;
  // Public, named biographical requests. Never forward surrounding instructions.
  const bio = text
    .replace(
      /^(?:(?:who (?:is|was)|who['’]s|tell me (?:more )?about|(?:give|show) me (?:more )?(?:information|info|details) (?:on|about)|what (?:do you know|can you tell me) about|do you know|(?:a )?(?:bio|biography|background) of)\s+)/i,
      "",
    )
    .replace(/[?!. ]+$/, "");
  const [who, where, ...extra] = bio.split(/ (?:at|from|of) /i);
  if (
    who.toLowerCase() === publicFounder.name.toLowerCase() &&
    where &&
    !extra.length &&
    !sensitive(where) &&
    /^[\p{L}][\p{L}\p{N} &.'’-]{1,70}$/u.test(where) &&
    !/\b(?:my|our|private|company directory|internal|local|client|customer|office|school|project|workspace|home|work)\b/i.test(
      where,
    )
  )
    return {
      query: publicFounder.name + " at " + where,
      explicit: false,
      person: true,
    };
  const topic = bio.match(
    /(?:['’]s| and (?:his|her|their)) (career|background|biography|projects|work|company|education)$/i,
  );
  if (
    bio.slice(0, topic?.index).toLowerCase() ===
    publicFounder.name.toLowerCase()
  )
    return {
      query: [publicFounder.name, topic?.[1]].filter(Boolean).join(" "),
      explicit: false,
      person: true,
    };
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
const publicFounder = Object.freeze({
  name: "Mohamed Gad",
  company: "Old Alex Hub",
  url: "https://www.mohamedgad.com/oldalexhub",
});
function asksDeveloper(text) {
  const product = text.replace(
    /(?:^| )(?:you|(?:the )?nexus(?: ai)?(?: workspace| ?llm)?(?: app| application)?|this (?:app|application|assistant))$/i,
    "",
  );
  const built =
    product !== text &&
    (/^(?:who|(?:which|what) company) (?:made|built|created|developed|designed|programmed|coded)$|^who(?: is|['’]s) behind$/i.test(
      product,
    ) ||
      /^(?:(?:who|what)(?: is| are|['’]s) )?(?:the )?(?:creators?|developers?|maker|company behind|team behind)(?: of)?$/i.test(
        product,
      ));
  return (
    built ||
    /^(?:(?:who|what)(?: is| are|['’]s) )?(?:your|the|nexus['’]s) (?:creator|developers?|maker|development team)$/i.test(
      text,
    ) ||
    /^who (?:were you|was nexus(?: llm)?) (?:built|developed|created) by$/i.test(
      text,
    ) ||
    /^(?:(?:who|what)(?: is|['’]s) )?old alex hub(?:,? llc)?$/i.test(text)
  );
}
function developer(raw) {
  if (raw.length > 500) return;
  const text = raw
    .trim()
    .replace(/\s+/g, " ")
    .replace(
      /^(?:(?:hi|hey|hello|ok|okay)(?: nexus)?[!,. ]+|nexus[, ]+|(?:can|could|would) you tell me (?:more )?(?:about )?|please |tell me (?:more )?(?:about )?|and )+/i,
      "",
    )
    .replace(/[?.! ]+$/, "");
  const publisher = "Old Alex Hub, LLC developed the Nexus LLM application.";
  if (asksDeveloper(text)) return publisher;

  // Only short-circuit when every clause concerns Nexus itself. Leave mixed
  // requests (including explicit model questions) to the normal chat route.
  let name = false,
    capabilities = false,
    company = false;
  const parts = text.split(/\s*(?:[?!.;,]+(?:\s+and\b)?|\band\b|&)\s*/i);
  for (const part of parts) {
    if (
      /^(?:who are you|what(?: is|['’]s) your name|your name|introduce yourself|tell me about yourself|yourself)$/i.test(
        part,
      )
    ) {
      name = true;
    } else if (
      /^(?:what (?:do you do(?: best)?|can you (?:do|help (?:me )?with)|are you (?:best|good) at|are your (?:strengths|capabilities))|your (?:strengths|capabilities))$/i.test(
        part,
      )
    ) {
      capabilities = true;
    } else if (asksDeveloper(part)) company = true;
    else return;
  }
  const answer = [];
  if (name)
    answer.push("I’m Nexus, an AI assistant developed by Old Alex Hub, LLC.");
  else if (company) answer.push(publisher);
  if (capabilities)
    answer.push(
      "I’m best at explaining complex topics, writing and debugging code, and helping you make sense of documents and data.",
    );
  return answer.join(" ");
}
function organization(raw, previous) {
  const follow =
    /^(?:and )?who (?:owns|runs|founded|is behind) (?:it|that company|the company|them)\s*[?.!]*$/i.test(
      raw.trim(),
    ) &&
    /\bold alex hub\b/i.test(previous || "") &&
    /(?:Nexus LLM application|Nexus, an AI assistant developed by Old Alex Hub|founder and owner of Old Alex Hub|built NEXUS at Old Alex Hub)/i.test(
      previous,
    );
  const name = follow ? "Old Alex Hub" : ownership(raw);
  if (!name || !/^old\s*alex(?:\s*hub)?(?:,?\s*llc)?$/i.test(name)) return;
  return {
    text: "Mohamed Gad is the founder and owner of Old Alex Hub, LLC [1]. Old Alex Hub developed the Nexus LLM application.",
    sources: [
      {
        title: publicFounder.name + " · " + publicFounder.company,
        url: publicFounder.url,
        excerpt: "Mohamed Gad, founder and owner of Old Alex Hub LLC.",
      },
    ],
  };
}

// Resolve references only inside a plain public lookup. Prior answers may confirm
// a public name, but cannot introduce arbitrary query terms, links or instructions.
function reference(query) {
  const text = query
    .trim()
    .replace(
      /^(?:(?:about|for|on|more|information|info|details|find|tell|give|show|me|look|up|research|search|the|web|internet|online|background|biography|and|can|you|everything|know|what|do|who|is|does|where|did|has|all|work|profile|of|career|news|latest|life)[\s,:]+)+/i,
      "",
    );
  if (
    /^IT\s+(?:support|security|systems|infrastructure|department|services|jobs)\b/i.test(
      text,
    )
  )
    return;
  return text.match(
    /^(?:him|her|his|he|she|they|them|their|it|its|(?:this|that) (?:person|company|organization|business)|عنه|عنها|عنهم)(?=$|[\s,.?!])/i,
  )?.[0];
}
function priorPublicSubject(query, turns) {
  const ref = reference(query);
  const company =
    /^(?:it|its|(?:this|that) (?:company|organization|business))$/i.test(
      ref || "",
    );
  for (const turn of turns.slice(-3).reverse()) {
    const prompt = turn.prompt?.trim(),
      reply = turn.answer?.slice(0, 550).replace(/[*_#]/g, "").trim();
    if (
      !prompt ||
      !reply ||
      prompt.length > 160 ||
      sensitive(prompt) ||
      declinesWeb(prompt) ||
      /[\r\n]|\b(?:confidential|my|our|private|internal|client|patient|employee|customer|colleague|remember|memory|files?|document|project|team|contact|friend|coworker|family)\b/i.test(
        prompt,
      )
    )
      break;
    if (developer(prompt) && reply.includes(publicFounder.company))
      return company || /^(?:them|their|they)$/i.test(ref || "")
        ? { name: publicFounder.company }
        : undefined;
    const intent = webQuery(prompt);
    const prior = intent?.query || prompt;
    const name = prior
      .replace(/^(?:about|for|who is|who was|tell me (?:more )?about)\s+/i, "")
      .replace(/[?.!\s]+$/, "");
    const clean = name.replace(/ (?:owner|founder) official$/i, "");
    if (
      /^[\p{L}][\p{L}’'-]+(?: [\p{L}][\p{L}’'-]+){1,4}$/u.test(clean) &&
      !/\b(?:and|or|the|my|for|with|your|our|their|this|that|about|new|search|tell|me|who|what|why|from|how|more|give|him|her|them|you|it)\b/i.test(
        clean,
      ) &&
      (/^(?:who is |who was |tell me (?:more )?about )/i.test(prompt) || intent)
    ) {
      if (company && name !== clean) return { name: clean };
      const parts = clean.split(/ (?:at|of|from) /i);
      if (
        name === clean &&
        parts.every((part) => reply.toLowerCase().includes(part.toLowerCase()))
      ) {
        // Only reuse an affiliation the user included in a public request.
        if (clean.toLowerCase() === publicFounder.name.toLowerCase())
          return company ? { name: publicFounder.company } : publicFounder;
        if (parts.length === 2)
          return company
            ? { name: parts[1] }
            : { name: parts[0], company: parts[1] };
        if (!company) return { name: clean };
      }
    }
    if (
      !reference(prior) &&
      !organization(prompt) &&
      !/^who (?:owns|runs|founded) it\??$/i.test(prompt)
    )
      break;
    if (
      reply.startsWith(publicFounder.name + " ") &&
      reply.includes(publicFounder.company)
    )
      return company ? { name: publicFounder.company } : publicFounder;
    if (!reference(prior)) break;
  }
}
// Continue a public lookup only after a successful research or attribution turn.
// Normal conversation, file context, and failed searches do not start a lookup.
function publicFollowup(prompt, turns) {
  if (
    !/^(?:please )?(?:tell me more about|what else (?:do you know|can you tell me) about|more (?:info |information )?about) (?:him|her|them|that person|that company)\s*[?.!]*$/i.test(
      prompt.trim(),
    )
  )
    return;
  const last = turns.at(-1);
  if (!last || !["research", "attribution"].includes(last.skill)) return;
  const subject = priorPublicSubject(prompt, turns);
  if (!subject) return;
  return (
    "about " + subject.name + (subject.company ? " at " + subject.company : "")
  );
}
module.exports = {
  webQuery,
  organization,
  declinesWeb,
  publicFounder,
  developer,
  reference,
  priorPublicSubject,
  publicFollowup,
};
