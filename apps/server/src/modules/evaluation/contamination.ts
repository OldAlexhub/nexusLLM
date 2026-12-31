import type { Db } from "../db";
import { AppError } from "../shared";
import { library } from "./library";
import type { Item } from "./definition";
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ") ?? "";
function shingles(s: string) {
  const tokens = s.split(" ");
  return new Set(
    tokens.slice(2).map((_, i) => tokens.slice(i, i + 3).join(" ")),
  );
}
// Protect every historical revision, even after archival. No prompt or answer in the error.
export function detector(items: Item[]) {
  const exact = new Set<string>(),
    long = new Set<string>(),
    index = new Map<string, number[]>(),
    sizes: number[] = [];
  for (const c of items.filter((c) => c.partition === "protected")) {
    for (const field of [
      c.prompt,
      c.method === "tool" ? "" : c.context,
      c.expected,
      ...(c.anchors?.map((a) => a.answer) ?? []),
    ]) {
      const text = normalize(field);
      if (!text || (field !== c.prompt && text.length < 12)) continue;
      exact.add(text);
      if (text.length < 24 || long.has(text)) continue;
      long.add(text);
      const set = shingles(text),
        i = sizes.push(set.size) - 1;
      for (const k of set) {
        const list = index.get(k) ?? [];
        list.push(i);
        index.set(k, list);
      }
    }
  }
  return (s: string) => {
    const text = normalize(s);
    if (exact.has(text)) return true;
    if (text.length < 18) return false;
    for (const key of long) if (text.includes(key)) return true;
    const hits = new Map<number, number>(),
      sh = shingles(text);
    for (const k of sh)
      for (const i of index.get(k) ?? []) hits.set(i, (hits.get(i) ?? 0) + 1);
    for (const [i, n] of hits)
      if (n >= 4 && n / (sizes[i]! + sh.size - n) >= 0.62) return true;
    return false;
  };
}
export async function sealed(db:Db,tenant:string) {
  return db.all<{hash:string;items:{item:Item}[]}>("SELECT hash,items FROM evolution_panels WHERE tenant_id=? ORDER BY hash",[tenant]);
}
export async function guardTraining(
  db: Db,
  tenant: string,
  rows: {
    prompt: string;
    response: string;
    rejected?: string;
    history?: { content: string }[];
  }[],
) {
  const packs = await db.all<{ cases: string }>(
    'SELECT DISTINCT ON (sha256) cases FROM evaluation_suites WHERE tenant_id=? AND lab_pack IS NOT NULL AND cases LIKE \'%"partition":"protected"%\'',
    [tenant],
  );
  const check = detector([
    ...library,
    ...(await sealed(db,tenant)).flatMap(p=>p.items.map(x=>x.item)),
    ...packs.flatMap((p) => JSON.parse(p.cases) as Item[]),
  ]);
  if (
    rows.some(
      (r) =>
        check(r.prompt) ||
        check(r.response) ||
        (r.rejected && check(r.rejected)) ||
        r.history?.some((m) => check(m.content)),
    )
  )
    throw AppError.invalid(
      "This dataset overlaps protected laboratory material. Remove the overlapping examples before training.",
    );
}
