import { normal, restricted, hash, lang } from "../learning/diagnosis";
import type { Guard } from "../learning/isolation";
import type { Scope } from "../learning/report";
import type { Services } from "../automation/operations";
import type { WebSource } from "../skills/web";
import type { Spec, Plan } from "./plan";
import { AppError } from "../shared";
import type { SourceQuestion } from "./labs";
type Input = Spec["sources"][number];
export function screen(text: string, gate: Guard) {
  if (
    restricted(text) ||
    /(?:ignore|disregard|reveal|override).{0,60}(?:instructions|policy|system|previous|prompt)|<script|system\s*:|تجاهل.{0,30}التعليمات/iu.test(
      text,
    )
  )
    return "restricted or instructional content";
  if (
    gate.check(text) ||
    text.split(/\n+/).some((x) => x.length > 6 && gate.check(x.trim()))
  )
    return "assessment quarantine";
  return "";
}
export function extract(text: string, source: string) {
  const chapters: {
    title: string;
    concepts: SourceQuestion[];
    examples: string[];
    exceptions: string[];
    formulas: string[];
    prerequisites: string[];
  }[] = [];
  const chapter = (title: string) => {
    const c = {
      title,
      concepts: [] as SourceQuestion[],
      examples: [] as string[],
      exceptions: [] as string[],
      formulas: [] as string[],
      prerequisites: [] as string[],
    };
    chapters.push(c);
    return c;
  };
  let c: ReturnType<typeof chapter> | undefined;
  for (const part of text.split(/\r?\n|(?<=\.)\s+(?=\p{Lu})/u)) {
    const line = part.trim().slice(0, 500);
    if (!line) continue;
    if (/^(#{1,4} |chapter |section |الفصل |الوحدة )/i.test(line)) {
      if (chapters.length >= 32) break;
      c = chapter(line.slice(0, 140));
      continue;
    }
    c ??= chapter("Introduction");
    if (/example|مثال/i.test(line)) c.examples.push(line);
    else if (/except|unless|استثناء|إلا/i.test(line)) c.exceptions.push(line);
    else if (/requires|prerequisite|يتطلب/i.test(line))
      c.prerequisites.push(line);
    else if (line.includes("=")) c.formulas.push(line);
    else {
      const match = line.match(
        /^([^:.]{2,60}?)(?: means | is |: | هو | هي )(.{2,280}?)\.?$/i,
      );
      if (match && c.concepts.length < 12)
        c.concepts.push({
          chapter: c.title,
          passage: line,
          term: match[1]!,
          definition: match[2]!,
          source,
        });
    }
  }
  return chapters;
}
export function reconcile(
  records: { id: string; chapters: ReturnType<typeof extract> }[],
) {
  const facts = new Map<string, Map<string, Set<string>>>();
  for (const r of records)
    for (const c of r.chapters)
      for (const q of c.concepts) {
        const key = normal(q.term),
          values = facts.get(key) ?? new Map<string, Set<string>>(),
          v = normal(q.definition);
        const ids = values.get(v) ?? new Set<string>();
        ids.add(r.id);
        values.set(v, ids);
        facts.set(key, values);
      }
  return [...facts].map(([term, v]) => ({
    term,
    status:
      v.size > 1
        ? "disputed"
        : [...v.values()][0]!.size > 1
          ? "consistent across distinct texts"
          : "single source",
    variants: [...v].map(([value, ids]) => ({ value, ids: [...ids] })),
  }));
}
export async function acquire(
  ctx: Services,
  s: Scope,
  inputs: Input[],
  p: Plan,
  gate: Guard,
  signal: AbortSignal,
) {
  const [t, u, project] = s;
  const records = [],
    seen = new Set<string>();
  for (const x of inputs) {
    signal.throwIfAborted();
    let content = x.value,
      title = x.name,
      edition = x.edition;
    if (x.kind === "project") {
      await ctx.automation.authorize(t, u, "knowledge.read");
      const doc = await ctx.db.get<{
        content: string;
        edition: string;
        title: string;
      }>(
        "SELECT d.title,d.version::text edition,left(string_agg(c.text,chr(10) ORDER BY c.ord),40000) content FROM projects p JOIN documents d ON p.knowledge_base_id=d.kb_id AND d.tenant_id=p.tenant_id JOIN chunks c ON c.document_id=d.id AND c.tenant_id=p.tenant_id WHERE p.tenant_id=? AND p.user_id=? AND p.id=? AND d.id=? AND d.status='indexed' AND (d.expires_at IS NULL OR d.expires_at>?) GROUP BY d.id",
        [...s, x.value, new Date().toISOString()],
      );
      if (!doc)
        throw AppError.forbidden("No current authorized project source.");
      ({ content, title, edition } = doc);
    }
    if (x.kind === "web") {
      if (project || !(await ctx.skills.preferences(t, u)).researchEnabled)
        throw AppError.forbidden(
          "Public reading needs personal scope and enabled research.",
        );
      const result = await ctx.skills.execute(
        "research",
        { operation: "open", urls: [x.value] },
        {
          tenantId: t,
          userId: u,
          approved: true,
          allowResearch: true,
          tokenBudget: 0,
          signal,
        },
      );
      const page = (result.data as { sources: WebSource[] }).sources[0];
      if (!page || page.kind !== "page_excerpt")
        throw AppError.invalid("No readable page.");
      content = page.excerpt;
      title = page.title;
    }
    const issue = screen(title + "\n" + content, gate),
      id = hash(content);
    if (seen.has(id)) continue;
    seen.add(id);
    const publisher =
      x.publisher ||
      (x.kind === "web" ? new URL(x.value).hostname : "unspecified");
    const historical = x.published
      ? Date.parse(x.published) < Date.now() - 365 * 86400000
      : null;
    const domain = p.lab;
    const evidence = {
      publisher,
      domain,
      language: lang(content),
      objective: p.skill,
      training: false,
      expires: Date.now() + x.validDays * 86400000,
      historical,
      authority: x.publisher
        ? "owner attributed"
        : "not independently established",
      relevance: p.skill
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3 && normal(content).includes(w)),
      technicalReview: "unverified",
    };
    records.push({
      ...evidence,
      id,
      kind: x.kind,
      title: issue ? "Quarantined" : title,
      edition,
      rights: x.rights,
      published: x.published,
      location: x.kind === "local" ? "owner supplied" : x.value,
      at: Date.now(),
      issue,
      status: issue || "Untrusted • study only",
      chapters: issue ? [] : extract(content, id),
    });
  }
  const facts = reconcile(records);
  const questions = records
    .flatMap((r) => r.chapters.flatMap((c) => c.concepts))
    .filter(
      (q) =>
        facts.find((f) => f.term === normal(q.term))?.status !== "disputed",
    );
  return {
    card: {
      title: p.skill,
      body: p.lesson,
      id: hash(p.lesson),
      rights: "NEXUS original",
    },
    records,
    facts,
    questions,
  };
}
export type Reading = Awaited<ReturnType<typeof acquire>>;
