import type { Db } from "../db";
import { detector, sealed } from "../evaluation/contamination";
import { library, libraryHash } from "../evaluation/library";
import type { Item } from "../evaluation/definition";
import { hash, math, normal, restricted, type Policy } from "./diagnosis";

export const canonical = (s: string) =>
  normal(s)
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/[?؟.,!]+$/g, "")
    .replace(/\s*([+*/%()-])\s*/g, "$1");
const tokens = (s: string) =>
  new Set(
    normal(s)
      .replace(
        /\b(?:compute|calculate|please|find|what is|determine|the|give|report|return|identify|provide|state|which|for)\b|احسب/g,
        " ",
      )
      .match(/[\p{L}\p{N}]+|[+*/%-]/gu),
  );
export const template = (s: string) =>
  [...tokens(s)].map((x) => x.replace(/\d+/g, "#")).join(" ");
export function similar(a: string, b: string) {
  if (canonical(a) === canonical(b)) return true;
  const x = tokens(a),
    y = tokens(b);
  if (x.size < 3 || y.size < 3) return false;
  const common = [...x].filter((w) => y.has(w)).length;
  return common >= 3 && common / (x.size + y.size - common) >= 0.68;
}
export function guard(items: Item[], stamp = "test") {
  const held = items.filter((c) => c.partition !== "development");
  const match = detector(
    held.map((c) => ({ ...c, partition: "protected" as const })),
  );
  const exact = new Set<string>(),
    families = new Set<string>(),
    shapes = new Set<string>(),
    phrases: string[] = [];
  for (const c of held) {
    families.add(c.id);
    families.add(c.provenance);
    for (const s of [
      c.prompt,
      c.context,
      c.expected,
      ...(c.anchors ?? []).map((a) => a.answer),
    ]) {
      if (!s) continue;
      if (s === c.prompt || s.length >= 10) exact.add(canonical(s));
      if (s.length > 15) phrases.push(s);
    }
    const m = math(c.prompt);
    if (m) exact.add(canonical(m.prompt));
    const shape = template(c.prompt);
    if (shape.split(" ").length >= 4) shapes.add(shape);
  }
  return {
    stamp,
    check(s: string, family?: string) {
      if (family && families.has(family)) return "family";
      if (!s) return "";
      if (exact.has(canonical(s))) return "exact";
      if (match(s) || (s.length >= 10 && phrases.some((x) => similar(x, s))))
        return "near";
      if (shapes.has(template(s))) return "template";
      return "";
    },
  };
}
export async function partitions(db: Db, t: string) {
  const packs = await db.all<{ cases: string; sha256: string }>(
    "SELECT DISTINCT ON (sha256) sha256,cases FROM evaluation_suites WHERE tenant_id=? AND lab_pack IS NOT NULL ORDER BY sha256",
    [t],
  );
  const panels=await sealed(db,t);
  return guard(
    [...library,...panels.flatMap(p=>p.items.map(x=>x.item)), ...packs.flatMap((p) => JSON.parse(p.cases) as Item[])],
    hash(libraryHash + panels.map(p=>p.hash).join(",") + packs.map((p) => p.sha256).join(",")),
  );
}
export type Guard = ReturnType<typeof guard>;
export type Example = { prompt: string; response: string; rejected: string };
export function eligible(
  p: Policy,
  training: boolean,
  scope: string,
  synthetic: boolean,
) {
  return (
    p.enabled &&
    training &&
    p.corrections &&
    p.review &&
    (synthetic
      ? p.synthetic
      : p.conversation && (scope ? p.project : p.personal))
  );
}
export function validateExample(x: Example, gate: Guard) {
  if (
    !x.prompt ||
    !x.response ||
    !x.rejected ||
    Object.values(x).some(restricted)
  )
    return "privacy";
  if (Object.values(x).some((v) => gate.check(v))) return "quarantine";
  const m = math(x.prompt);
  if (
    !m ||
    String(m.value) !== x.response ||
    !Number.isFinite(Number(x.rejected)) ||
    String(Number(x.rejected)) !== x.rejected ||
    Number(x.rejected) === m.value
  )
    return "invalid";
  return "pending review";
}
export function membership(example: Example, previous: Example[]) {
  for (const old of previous) {
    if (canonical(old.prompt) === canonical(example.prompt))
      return old.response === example.response ? "duplicate" : "disputed";
    if (
      !(math(old.prompt) && math(example.prompt)) &&
      similar(old.prompt, example.prompt)
    )
      return "near duplicate";
  }
  return "distinct";
}
