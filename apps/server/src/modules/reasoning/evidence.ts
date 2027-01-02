import { createHash } from "node:crypto";
import type { WebSource } from "../skills/web";
export type Status =
  | "verified"
  | "partially supported"
  | "inferred"
  | "assumed"
  | "disputed"
  | "unverified"
  | "outdated"
  | "contradicted";
export type Claim = {
  statement: string;
  source: string;
  location: string;
  retrievedAt: string;
  effective?: string;
  published?: string;
  method: string;
  status: Status;
  result?: number;
};
export const digestBytes = (value: Buffer | string) =>
  createHash("sha256").update(value).digest("hex");
const number = /-?\d+(?:,\d{3})*(?:\.\d+)?%?/g;
const figures = (text: string): string[] => text.match(number) ?? [];
const relevant =
  /\d|summar|schedule|incentive|payment|provision|bonus|except|unless|exclu|amend|defin|appendix|exhibit|footnote|supersede|qualif|payment|preceden|tariff|shall|effective|did not|not eligible|limit|rate|cap\b|[*†]/i;
const exceptions =
  /except|unless|exclu|bonus|footnote|[*†]|not eligible|override|waive/i;
const scope =
  /\b(?:east|west|north|south|night|daytime|weekends?|weekdays?|holiday|peak|off-peak|domestic|international|per (?:hour|trip|mile|day)|tier \w+|route \w+)\b/i;
const currency =
  /\b(?:USD|EUR|GBP|EGP|CAD|km|kg|mile|hours?|minutes?)\b|[$€£%]/i;
const date = /\b\d{4}(?:-\d{2}-\d{2})?\b/;
export function extract(text: string) {
  let section = "body",
    page = "",
    examined = 0;
  const sections = new Set<string>(),
    links = new Set<string>(),
    headings = new Set<string>();
  const passages = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    examined++;
    if (/^page\s+\d+/i.test(line)) page = line.match(/^page\s+\d+/i)![0];
    if (
      /^(?:#{1,5} |section\s+|summary\b|detail|schedule|amendment|appendix|exhibit|definition|footnote)/i.test(
        line,
      )
    ) {
      section = line.slice(0, 80);
      const heading = line.match(/^(appendix|exhibit)\s+\w+/i)?.[0];
      if (heading) headings.add(heading.toLowerCase());
    }
    sections.add(section);
    for (const r of line.matchAll(/(?:appendix|exhibit)\s+\w+/gi))
      links.add(r[0].toLowerCase());
    if (!relevant.test(line) && line.length > 160) continue;
    const effective = line.match(
      /(?:effective|as of|starting|valid from)\D{0,12}(\d{4}(?:-\d\d-\d\d)?)/i,
    )?.[1];
    const published = line.match(
      /(?:publish\w*|publication|issued)\D{0,12}(\d{4}(?:-\d\d-\d\d)?)/i,
    )?.[1];
    const values = figures(
      line
        .replace(/\b\d{4}-\d\d-\d\d\b/g, "")
        .replace(/\b(?:page|tier|section|route)\s+\d+/gi, ""),
    ).filter((n) => n !== effective && n !== published);
    const unit = line
      .match(currency)?.[0]
      .toUpperCase()
      .replace("$", "USD")
      .replace("€", "EUR")
      .replace("£", "GBP");
    const topic = line
      .match(
        /\b(?:bonus|incentive|discount|limit|cap|penalty|fee|payment|price|rate|tariff)\b/i,
      )?.[0]
      .toLowerCase();
    passages.push({
      line,
      index: i,
      location: [page, section, "line " + (i + 1)].filter(Boolean).join(" · "),
      effective,
      published,
      unit,
      scope: line.match(scope)?.[0].toLowerCase(),
      values,
      topic: /^(?:rate|price|payment|tariff|fee)$/.test(topic ?? "")
        ? "rate"
        : topic,
      exception: exceptions.test(line),
      priority:
        /summary|detail|exception|amend|rate|bonus|effective|exclu|[*†]|preceden/i.test(
          line,
        )
          ? 2
          : relevant.test(line)
            ? 1
            : 0,
    });
  }
  return {
    passages,
    examined,
    sections: [...sections],
    unresolved: [...links].filter((r) => !headings.has(r)),
  };
}
const cache = new Map<
  string,
  { at: number; map: ReturnType<typeof extract> }
>();
export function coverage(text: string, version?: string) {
  if (!version || text.length > 500000) return extract(text);
  const key = digestBytes(version + ":" + digestBytes(text)),
    now = Date.now();
  for (const [k, v] of cache) if (now - v.at > 180000) cache.delete(k);
  const old = cache.get(key);
  if (old) return old.map;
  const map = extract(text);
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(key, { map, at: now });
  return map;
}
export type Source = {
  id: string;
  title: string;
  text: string;
  version?: string;
  index?: number;
  at?: string;
};
export function reconcileSources(sources: Source[], deep = false) {
  const maps = sources.map((s) => coverage(s.text, s.version)),
    notes = new Set<string>(),
    claims: Claim[] = [];
  const rows = maps.flatMap((m, i) =>
    m.passages.map((r) => ({ ...r, s: sources[i]! })),
  );
  // Schedules often print the headline incentive beside core and bonus amounts,
  // while each detailed tier carries both thresholds and a different increment.
  const headline = rows.flatMap((r) =>
    [
      ...r.line.matchAll(
        /\b(?:per\s+trip\s+|summary\s+)?incentive(?:\s+rate)?\s*:?\s*(?:USD\s*|\$\s*)(\d+(?:\.\d+)?)/gi,
      ),
    ].map((m) => ({ r, value: m[1]! })),
  );
  const tiers = rows.filter(
    (r) => /\d(?:\.\d+)?\s*%/.test(r.line) && /(?:\$|USD)\s*\d/i.test(r.line),
  );
  const selected = new Set<(typeof rows)[number]>();
  let conflict = false;
  for (const { r, value } of headline) {
    const scoped = tiers.filter(
      (t) => t.scope === r.scope || !t.scope || !r.scope,
    );
    if (!scoped.length) continue;
    selected.add(r);
    for (const t of scoped) selected.add(t);
    if (
      !scoped.some((t) =>
        [...t.line.matchAll(/(?:\$|USD)\s*(\d+(?:\.\d+)?)/gi)].some(
          (m) => Number(m[1]) === Number(value),
        ),
      )
    ) {
      conflict = true;
      notes.add(
        "The headline incentive " +
          value +
          " differs from the listed tier amounts. Check whether the same performance band and period apply. No controlling rate assumed.",
      );
    }
  }
  const expired = rows.filter((r) =>
    /\b(?:superseded by|no longer effective|withdrawn on)\b/i.test(r.line),
  );
  if (expired.length)
    notes.add(
      "A passage is marked as superseded or withdrawn. Check the governing replacement.",
    );
  const comparable = rows
    .filter(
      (r) =>
        r.values.length === 1 &&
        !/^page|^(?:publication|effective) date/i.test(r.line),
    )
    .slice(0, deep ? 500 : 200);
  for (const [i, a] of comparable.entries())
    for (const b of comparable.slice(i + 1)) {
      if (a.topic && b.topic && a.topic !== b.topic) continue;
      if (a.scope !== b.scope || a.exception !== b.exception) {
        notes.add("Scope or exception differs. Compare only like terms.");
        continue;
      }
      if (a.unit && b.unit && a.unit !== b.unit) {
        notes.add("Different units or currencies require a conversion basis.");
        continue;
      }
      if (a.effective !== b.effective && (a.effective || b.effective))
        notes.add(
          "Effective dates differ. Confirm the applicable period and amendment precedence.",
        );
      if (
        a.values[0] === b.values[0] ||
        Number(a.values[0]!.replaceAll(",", "")) ===
          Number(b.values[0]!.replaceAll(",", "")) ||
        (a.effective && b.effective && a.effective !== b.effective)
      )
        continue;
      if (
        !a.unit &&
        !b.unit &&
        !a.topic &&
        !b.topic &&
        !/summary|detail|amendment/i.test(a.line + b.line)
      )
        continue;
      conflict = true;
      selected.add(a);
      selected.add(b);
    }
  if (
    rows.some((r) => /all .*qualify/i.test(r.line)) &&
    rows.some((r) => /exclu/i.test(r.line))
  )
    conflict = true;
  if (rows.some((r) => /\bamendment|supersede/i.test(r.line)))
    notes.add(
      "Check amendment authority, effective date and precedence before applying a rate.",
    );
  if (
    rows.some((r) => /\b(official|regulator|government|agency)\b/i.test(r.line))
  )
    notes.add(
      "A governing issuer carries more weight than commentary within its scope. Authenticate the issuer and applicable version. Publication date alone does not establish priority.",
    );
  if (rows.some((r) => r.published || r.effective))
    notes.add("Publication and effective dates serve different purposes.");
  if (rows.some((r) => /_{3,}/.test(r.line)))
    notes.add("Blank fields remain unspecified. Check the completed schedule.");
  const unresolved = maps.flatMap((m) => m.unresolved);
  if (unresolved.length)
    notes.add("Missing references — " + unresolved.slice(0, 10).join(", "));
  const sorted = [...rows].sort(
    (a, b) =>
      Number(selected.has(b)) - Number(selected.has(a)) ||
      b.priority - a.priority,
  );
  const picked = sorted.slice(0, deep ? 80 : 32);
  const citations = [],
    lines = [];
  for (const [i, r] of picked.entries()) {
    const index = r.s.index ?? i + 1;
    const quote = r.line.slice(0, 600);
    if (!r.s.text.includes(quote))
      throw Error("Source changed during inspection");
    const retrievedAt = r.s.at ?? new Date().toISOString();
    claims.push({
      statement: quote,
      source: r.s.id,
      location: r.location,
      retrievedAt,
      effective: r.effective,
      published: r.published,
      status: expired.includes(r)
        ? "outdated"
        : conflict && selected.has(r)
          ? "disputed"
          : "partially supported",
      method: "verbatim extraction",
    });
    citations.push({
      index,
      documentId: r.s.id,
      title: r.s.title,
      version: 1,
      section: r.location,
      excerpt: quote,
      retrievedAt,
    });
    lines.push("[" + index + "] " + quote.replace(/[<>\[\]\x60!\\]/g, "\\$&"));
  }
  const omitted = rows.length - picked.length;
  const incomplete = !!(
    expired.length ||
    omitted ||
    unresolved.length ||
    picked.some((r) => r.line.length > 600) ||
    !rows.length ||
    comparable.length >= (deep ? 500 : 200)
  );
  const text = [
    conflict
      ? "Possible conflict. The controlling provision is unresolved. Confirm scope and precedence."
      : "Evidence review. Applicability and precedence remain unconfirmed.",
    ...notes,
    ...lines,
    "Reviewed " +
      maps.reduce((a, m) => a + m.examined, 0) +
      " nonempty lines across " +
      maps.reduce((a, m) => a + m.sections.length, 0) +
      " sections." +
      (incomplete
        ? " Partial extraction. Check omitted passages and original tables."
        : ""),
  ].join("\n\n");
  return { claims, citations, text, incomplete, conflict, maps };
}
export function supplied(q: string) {
  if (
    !/^\[\d+\]/.test(q) ||
    !/\b(?:check|compare|conflict|verify|cite|reconcile)\b/i.test(q)
  )
    return;
  const refs = [...q.matchAll(/^\[(\d{1,3})\]\s*([^\n]+)/gm)].map((m) => ({
    id: "inline:" + m[1],
    index: +m[1]!,
    title: "Supplied text",
    text: m[2]!,
  }));
  if (refs.length && new Set(refs.map((r) => r.index)).size === refs.length)
    return refs;
}
export function auditAnswer(answer: string, sources: string[]) {
  const claims: Claim[] = [];
  for (const statement of answer.split(/\n+|(?<=[.!?])\s+/).slice(0, 128)) {
    const refs = [...statement.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]!);
    const values = figures(
      statement.replace(/\[\d+\]/g, "").replace(/^\d+\.\s+/, ""),
    );
    const quotes = [...statement.matchAll(/["“]([^"”]{5,})["”]/g)].map(
      (m) => m[1]!,
    );
    if (!values.length && !quotes.length && !refs.length) continue;
    const indices = refs.length ? refs : sources.map((_, i) => i + 1);
    const evidence = indices.map((i) => sources[i - 1]);
    const valid =
      evidence.length &&
      evidence.every(Boolean) &&
      evidence.some(
        (s) =>
          values.every((v) => figures(s!).includes(v)) &&
          quotes.every((t) => s!.includes(t)),
      );
    claims.push({
      statement,
      source: indices.join(","),
      location: "excerpt",
      retrievedAt: new Date().toISOString(),
      method: "citation, number and quote comparison",
      status: valid ? "partially supported" : "unverified",
    });
  }
  return claims;
}
export function reviewWeb(sources: WebSource[], q: string) {
  const terms = (q.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter(
    (t) =>
      !/^(?:the|from|that|this|with|for|and|about|him|her|them|his|their|these|more|search|web|online|please|tell|give|who|what|how|where|when|can|you|me|sources?|cite|compare|find|current|is|are|of|on|in|to|latest|show|information|details|official)$/.test(
        t,
      ),
  );
  const pages = sources.filter((s) => {
    if (s.kind !== "page_excerpt") return false;
    const words = new Set(
      s.excerpt.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [],
    );
    return terms.some((term) => words.has(term));
  });
  const hosts = new Set(
    pages.map((x) => new URL(x.url).hostname.replace(/^www\./, "")),
  );
  const primary = pages.filter((x) =>
    /\.(gov|edu)(\.[a-z]+)?$|\.int$/.test(new URL(x.url).hostname),
  );
  const map = reconcileSources(
    pages.map((s) => ({
      id: s.url,
      title: s.title,
      text: s.excerpt,
      at: s.retrievedAt,
    })),
  );
  const dates = map.claims.filter((c) => c.effective || c.published);
  return {
    pages,
    enough: hosts.size >= 2 && !map.conflict,
    summary: [
      pages.length +
        " relevant page excerpts from " +
        hosts.size +
        " hosts. Snippets excluded from verification.",
      primary.length
        ? "Institutional sources available. Confirm jurisdiction."
        : "Primary authority unconfirmed.",
      map.conflict
        ? "Possible conflicting figures. Check units, dates and authority before relying on them."
        : "",
      dates.length
        ? "Check publication against effective dates."
        : "Current applicability unconfirmed.",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
