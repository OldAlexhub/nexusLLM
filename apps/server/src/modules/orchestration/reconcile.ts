import type { SkillResult, SkillScope } from "../skills";
import { readTables } from "../skills/data";
import type { Services } from "./profiles";

// Accept only explicit, same-currency rates with a unique stable contract ID.
// Keep arithmetic in minor units. Never infer a party, currency or payment period.
function amount(raw: string) {
  const m = raw.trim().match(/^(\d{1,10})(?:\.(\d{1,2}))?$/);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}
export async function reconcile(
  ctx: Services,
  s: SkillScope,
  data: SkillResult,
  docs: SkillResult,
  query: string,
) {
  const tableRef = data.citations?.[0];
  if (
    !tableRef ||
    !s.userId ||
    !s.conversationId ||
    s.apiKeyId ||
    s.config?.boundaries?.responseFormat ||
    !/rates?|payment/i.test(query)
  )
    return;
  const hits = await ctx.attachments.search(
    s.tenantId,
    s.userId,
    s.conversationId,
    query,
    16,
  );
  const rates = new Map<
    string,
    { amount: number; currency: string; source: number }
  >();
  const refs = [tableRef];
  for (const h of hits) {
    if (/\.(?:xlsx|csv|tsv)$/i.test(h.title)) continue;
    const reference = docs.citations?.find(
      (c) => c.documentId === h.documentId && c.section === h.heading,
    );
    if (!reference) continue;
    for (const line of h.text.split(/\r?\n/)) {
      const m = line
        .trim()
        .match(
          /^Contract(?: ID)?[:\s]+([A-Za-z0-9_-]{1,64})[\s,;|]+(?:payment )?rate[:\s]+([A-Z]{3})\s+(\d+(?:\.\d{1,2})?)\.?$/i,
        );
      if (!m) continue;
      const id = m[1]!,
        value = amount(m[3]!);
      if (value === null || rates.has(id)) return;
      refs.push({ ...reference, index: refs.length + 1, excerpt: line.trim() });
      rates.set(id, {
        amount: value,
        currency: m[2]!.toUpperCase(),
        source: refs.length,
      });
      if (rates.size > 40) return;
    }
  }
  if (!rates.size) return;
  const file = await ctx.attachments.download(
    s.tenantId,
    s.userId,
    s.conversationId,
    tableRef.documentId,
  );
  const [sheet] = await readTables(file.filename, file.content);
  if (!sheet || sheet.warnings.length) return;
  const header = sheet.rows[0]?.map((c) =>
    String(c).toLowerCase().trim().replace(/[_-]/g, " "),
  );
  if (!header || new Set(header).size !== header.length) return;
  const idCol = header.findIndex((h) => /^contract( id)?$/.test(h)),
    rateCol = header.findIndex((h) => /^(payment )?rate$/.test(h)),
    unitCol = header.indexOf("currency");
  if (Math.min(idCol, rateCol, unitCol) < 0) return;
  const results = [],
    seen = new Set<string>();
  let differences = 0;
  for (const [index, row] of sheet.rows.slice(1).entries()) {
    const id = String(row[idCol] ?? "").trim(),
      r = rates.get(id);
    if (!r) continue;
    const v = amount(String(row[rateCol]));
    if (
      seen.has(id) ||
      r.currency !== String(row[unitCol]).trim().toUpperCase() ||
      v === null
    )
      return;
    seen.add(id);
    const delta = v - r.amount;
    if (delta) differences++;
    results.push(
      "- " +
        id +
        " · " +
        r.currency +
        " " +
        (r.amount / 100).toFixed(2) +
        " [" +
        r.source +
        "] → " +
        (v / 100).toFixed(2) +
        " [1, row " +
        (index + 2) +
        "] · difference " +
        (delta / 100).toFixed(2),
    );
  }
  if (!results.length) return;
  return {
    citations: refs,
    text:
      "**Rate comparison**\n\n" +
      differences +
      " discrepancies in " +
      results.length +
      " matched contracts. " +
      (rates.size - results.length) +
      " extracted IDs had no matching row. Differences are sheet minus contract.\n\n" +
      results.join("\n") +
      "\n\nCoverage is limited to explicit rates in retrieved excerpts and the first worksheet. Confirm the payment period and terms before acting.",
    count: results.length,
  };
}
