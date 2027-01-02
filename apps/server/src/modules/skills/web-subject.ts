import {
  publicFounder,
  priorPublicSubject,
  reference,
  webQuery,
} from "../../../../vscode/research.cjs";

type Turn = { role: string; content: string };
export type PublicSubject = { name: string; company?: string };
function words(text: string) {
  return (
    " " +
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}’'-]+/gu, " ")
      .trim() +
    " "
  );
}
export function matchesSubject(subject: PublicSubject, text: string) {
  const content = words(text),
    name = words(subject.name);
  let index = content.indexOf(name);
  while (index !== -1) {
    if (
      !subject.company ||
      content
        .slice(Math.max(0, index - 450), index + 450)
        .includes(words(subject.company))
    )
      return true;
    index = content.indexOf(name, index + 1);
  }
  return false;
}

// Keep the passage around the matching name. A mention far below the fold
// must not make an unrelated navigation header the displayed evidence.
export function subjectExcerpt(subject: PublicSubject, body: string) {
  const text = body.slice(0, 12000).replace(/\s+/g, " ");
  const first = subject.name.split(" ")[0]!.toLowerCase();
  const lower = text.toLowerCase();
  let pos = lower.indexOf(first);
  while (pos >= 0) {
    const passage = text.slice(Math.max(0, pos - 200), pos + 450);
    if (matchesSubject(subject, passage)) return passage;
    pos = lower.indexOf(first, pos + first.length);
  }
}

// History is usable only when the visible request generated this exact search.
// A standalone skill invocation must never inherit a previous target by accident.
function recentRequests(query: string, history: Turn[]) {
  const current = history.at(-1);
  if (current?.role !== "user" || webQuery(current.content)?.query !== query)
    return [];
  const turns = [];
  for (let i = history.length - 2; i > 0; i -= 2) {
    const reply = history[i],
      request = history[i - 1];
    if (reply?.role !== "assistant" || request?.role !== "user") break;
    turns.unshift({ prompt: request.content, answer: reply.content });
  }
  return turns;
}
const fullName = /^[\p{L}][\p{L}'’-]+(?: [\p{L}][\p{L}'’-]+){1,3}$/u;
export function personLookup(query: string, history: Turn[] = []) {
  const raw = query
    .trim()
    .replace(/[?!.]+$/, "")
    .trim();
  const text = raw.replace(
    /^(?:about|for|who is|who was|who['’]s|tell me (?:more )?about)\s+/i,
    "",
  );
  const indirect = reference(text);
  const topic = text
    .replace(/(?:this|that) company/i, "")
    .match(
      /\b(?:career|education|news|awards|books|business|work|publications|projects|interviews|background|biography|company)\b/i,
    )?.[0];
  const prior = priorPublicSubject(query, recentRequests(query, history));
  let subject: PublicSubject | undefined;
  if (indirect) {
    if (!prior) return null;
    subject = prior;
  } else {
    const named = text.replace(
      /\s+(?:career|education|news|awards|books|work|publications|projects|interviews|background|biography|company)$/i,
      "",
    );
    const parts = named.split(/ (?:at|of|from) /i);
    if (
      words(named) === words(publicFounder.name + " " + publicFounder.company)
    )
      subject = publicFounder;
    else if (words(named) === words(publicFounder.name))
      subject =
        prior?.company && words(prior.name) === words(named)
          ? prior
          : publicFounder;
    else if (prior && words(named) === words(prior.name)) subject = prior;
    else if (
      fullName.test(parts[0]!) &&
      parts.length <= 2 &&
      (/^who(?: is| was|[\u2019\x27]s) /i.test(raw) ||
        parts.length === 2 ||
        /^about /i.test(raw) ||
        parts[0]!.split(" ").every((t) => /^\p{Lu}/u.test(t))) &&
      !/\b(?:is|are|what|the|and|or|how|my|our|they|their|this|that|why|who|when|where|owner|founder|official|your|to|in|on|for|of|with|from|best|vs|by|latest|current|news|today|weather|price|docs|documentation|api|new|please|give|show|tell|search|online|about|information)\b/i.test(
        parts[0]!,
      ) &&
      (parts.length === 1 ||
        /^[\p{L}\p{N}][\p{L}\p{N} &.'’-]{1,70}$/u.test(parts[1]!))
    )
      subject = { name: parts[0]!, company: parts[1] };
    else return;
  }
  return {
    subject,
    query: [
      '"' + subject.name + '"',
      subject.company && '"' + subject.company + '"',
      topic,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
