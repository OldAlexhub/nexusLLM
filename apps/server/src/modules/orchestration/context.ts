import { estimateTokens } from "../reasoning";
import type { ChatMessage } from "../chat/inference";
import type { SearchHit } from "../knowledge";
import { AppError } from "../shared";
const terms = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .match(/[\p{L}\p{N}]{2,}/gu)
      ?.slice(-100),
  );
const relevance = (q: Set<string>, s: string) =>
  [...terms(s)].filter((w) => q.has(w)).length;
export function rerank(hits: SearchHit[], query: string) {
  const q = terms(query),
    seen = new Set<string>(),
    docs = new Set<string>();
  const unique = hits
    .filter((h) => {
      const key = JSON.stringify([h.documentId, h.version, h.text.trim()]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((h, i) => ({
      h,
      score:
        relevance(q, h.title + " " + h.text) +
        1 / (1 + i) +
        (h.kbId === "attachment" ? 2 : 0) +
        (/summary/i.test(h.heading ?? "") ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score);
  const head: SearchHit[] = [],
    tail: SearchHit[] = [];
  for (const { h } of unique) {
    (docs.has(h.documentId) ? tail : head).push(h);
    docs.add(h.documentId);
  }
  return [...head, ...tail].sort(
    (a, b) => Number(b.kbId === "attachment") - Number(a.kbId === "attachment"),
  );
}
const important =
  /\d|must|never|don.t|only|instead|actually|correct|constraint|require|always|agreed|decided|use |remember|لازم|فقط|قصدي|(?:\p{Lu}\p{Ll}+ ){1,2}\p{Lu}/u;
export const cost = (m: ChatMessage) => estimateTokens(m.content) + 8;
export function allocate(
  fixed: ChatMessage[],
  turns: ChatMessage[],
  budget: number,
  query: string,
) {
  const q = terms(query),
    seen = new Set<string>(),
    keep = new Map<number, ChatMessage>();
  let left = budget - fixed.reduce((n, m) => n + cost(m), 0);
  const options = turns
    .map((m, i) => {
      const essential =
        i === turns.length - 1 ||
        (m.role === "user" && important.test(m.content));
      return {
        m,
        i,
        essential,
        score:
          relevance(q, m.content) +
          i / turns.length +
          (i >= turns.length - 3 ? 5 : 0) +
          (m.role === "user" ? 1 : 0),
      };
    })
    .sort(
      (a, b) =>
        Number(b.i === turns.length - 1) - Number(a.i === turns.length - 1) ||
        Number(b.essential) - Number(a.essential) ||
        b.score - a.score,
    );
  let compressed = 0;
  for (const { m, i } of options) {
    const key = m.role + m.content;
    if (seen.has(key) && i !== turns.length - 1) continue;
    seen.add(key);
    if (cost(m) <= left) {
      keep.set(i, m);
      left -= cost(m);
      continue;
    }
    if (i === turns.length - 1 || m.role === "system" || left < 0)
      throw AppError.invalid(
        "Essential instructions exceed the available context. Choose a larger context or split the request.",
      );
    const excerpts = m.content
      .split(/(?<=[.!?])\s+|\n+/)
      .filter(
        (s, index) =>
          (i === 0 && index === 0 && m.role === "user") ||
          important.test(s) ||
          relevance(q, s) > 0,
      );
    const brief = { ...m, content: "[Earlier excerpts]" };
    for (const line of excerpts) {
      const candidate = brief.content + "\n" + line;
      if (cost({ ...m, content: candidate }) <= left) brief.content = candidate;
      else if (m.role === "user" && line.length > 240) {
        const clip =
          brief.content + "\n" + line.slice(0, 120) + " … " + line.slice(-100);
        if (cost({ ...m, content: clip }) <= left) brief.content = clip;
      }
      if (left - cost(brief) < 4) break;
    }
    if (brief.content.includes("\n")) {
      keep.set(i, brief);
      left -= cost(brief);
      compressed++;
    }
  }
  return {
    messages: [
      ...fixed,
      ...[...keep].sort(([a], [b]) => a - b).map(([, m]) => m),
    ],
    dropped: turns.length - keep.size,
    compressed,
    used: budget - left,
  };
}
