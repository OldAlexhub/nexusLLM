// Match identifiers as units. A bare 6 in an amount or a page number is never a division.
const division =
  /(?<![\p{L}\p{N}])div(?:ision|ison)?[\s._#:-]*0*(\d{1,5})(?![\p{L}\p{N}])/giu;
export function divisions(value: string) {
  return [
    ...new Set(
      Array.from(value.normalize("NFKC").matchAll(division), (m) =>
        String(Number(m[1])),
      ),
    ),
  ];
}
function normalize(value: string) {
  return value
    .normalize("NFKC")
    .replace(division, (_, n) => "div " + Number(n))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
function forms(value: string) {
  return [
    normalize(value),
    normalize(value.replace(/([a-z])([A-Z])/g, "$1 $2")),
  ];
}

export function documentMatch(query: string) {
  const requests = forms(query).map((value) => " " + value + " ");
  return (doc: { title: string; filename: string }) => {
    const aliases = [doc.title, doc.filename]
      .flatMap((name) => [
        name,
        name.replace(/(?:\.(?:pdf|docx?|xlsx?|pptx?|txt|md|csv|tsv))+$/i, ""),
      ])
      .flatMap(forms);
    const alias = aliases
      .filter(
        (name) =>
          name.length >= 12 &&
          name.includes(" ") &&
          requests.some((request) => request.includes(" " + name + " ")),
      )
      .sort((a, b) => b.length - a.length)[0];
    if (!alias) return;
    const remainder = requests
      .find((r) => r.includes(" " + alias + " "))!
      .replace(" " + alias + " ", " ")
      .trim();
    const correction =
      /^(?:so )?(?:i (?:already )?asked (?:you )?about|i (?:said|meant)|i was asking about)(?: the)?(?: document| file)?(?: (?:but |and )?(?:yet )?you (?:couldn t|could not|didn t|did not|can t) answer(?: me)?)?$/.test(
        remainder,
      );
    return {
      score: alias.length,
      correction,
      referenceOnly:
        correction ||
        remainder
          .split(/\s+/)
          .every(
            (word) =>
              !word ||
              /^(?:it|its|s|is|here|hhere|this|that|the|file|document|one|please|in)$/.test(
                word,
              ),
          ),
    };
  };
}

// An opener supplies a topic, no question. Ask for the question without disclosing
// whether any document exists, reading private data or authorizing an action.
export function divisionOpener(text: string) {
  const m = text
    .trim()
    .match(
      /^(?:i said[,\s]+)?i(?: have(?: got)?| got|['’]ve got) a question (?:about|regarding|on) (?:the )?div(?:ision|ison)?[\s.#:-]*0*(\d{1,5})(?:\s+(?:in\s+)?([\p{L}][\p{L}'’-]*(?: [\p{L}][\p{L}'’-]*){0,2}))?\s*[.?!]*$/iu,
    );
  if (
    !m ||
    /\b(?:and|or|but|what|who|when|can|how|why|is|are|rate|rates|pay|please|approve|ignore|show|give|tell)\b/i.test(
      m[2] ?? "",
    )
  )
    return;
  const place = m[2]?.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return "Division " + Number(m[1]) + (place ? " in " + place : "");
}

type Message = { role: string; content: string };
function continuesTopic(text: string) {
  return (
    text.length <= 200 &&
    !/\b(?:instead|different|other|compare|another|switch)\b/i.test(text) &&
    (/\b(?:it|that|this|these|there|those|its|per trip|rates?|reimbursement|fuel|incentives?|tiers?|bonus|eligibility|conditions|requirements|schedule|how much)\b/i.test(
      text,
    ) ||
      /^(?:(?:what|how) about |and |in |for )?(?:19|20)\d\d[?.!]*$/i.test(text))
  );
}

// Follow a short chain of related user questions. Never use an assistant's
// citations or generated amounts as search instructions.
export function sourceQuery(query: string, history: Message[] = []) {
  if (divisions(query).length || !continuesTopic(query.trim())) return query;
  const users = history.filter((m) => m.role === "user");
  if (users.at(-1)?.content.trim() === query.trim()) users.pop();
  const year = /\b(?:19|20)\d{2}\b/;
  let selectedYear = query.match(year)?.[0];
  for (const message of users.slice(-3).reverse()) {
    const prior = message.content.trim();
    if (prior.length > 350) break;
    const ids = divisions(prior);
    if (ids.length > 1) break;
    if (ids.length === 1) {
      const reference = prior.match(
        /(?<![\p{L}\p{N}])div(?:ision|ison)?[\s._#:-]*\d{1,5}(?:[\p{L}\p{N} ._-]{0,120}?\b(?:19|20)\d{2}\b)?/iu,
      )?.[0];
      if (!reference) break;
      if (selectedYear && !reference.includes(selectedYear))
        return (
          query +
          "\nDivision " +
          ids[0] +
          (year.test(query) ? "" : " " + selectedYear)
        );
      return query + "\n" + reference;
    }
    if (!continuesTopic(prior)) break;
    selectedYear ??= prior.match(year)?.[0];
  }
  return query;
}
