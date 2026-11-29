/** Conservative extraction of directly stated facts. This is a rule-based suggestion, not inferred knowledge. */
export function statedFacts(text: string) {
  const facts: { key: string; value: string; content: string }[] = [];
  const seen = new Set<string>();
  for (const line of text
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .split(/(?<=[.!?])\s+|\r?\n/)) {
    const content = line.trim();
    if (!content || content.length > 500 || /^[>#]/.test(content)) continue;
    if (
      /password|passphrase|api[ -]?key|secret|access[ -]?token|social security|credit card|\bnx_live_|\bsk-[a-z0-9]|\b(?:\d[ -]?){13,19}\b/i.test(
        content,
      )
    )
      continue;
    const sentence = content.replace(/[.!]+$/, "");
    const named = sentence.match(
      /^(?:my|our) ([\p{L}\p{N}][\p{L}\p{N} _-]{1,50}?) (?:is|are) (.{1,400})$/iu,
    );
    const preference = sentence.match(/^I prefer (.{1,200}?) for (.{1,50})$/i);
    if (!named && !preference) continue;
    const key = (named ? named[1]! : `preference for ${preference![2]!}`)
      .trim()
      .replace(/\s+/g, " ")
      .toLocaleLowerCase("en-US");
    const value = (named ? named[2]! : preference![1]!).trim();
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({ key, value, content });
    if (facts.length === 5) break;
  }
  return facts;
}

export function normalizedMemory(text: string) {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "")
    .toLocaleLowerCase("en-US");
}

export function statedFact(text: string) {
  const facts = statedFacts(text);
  return facts.length === 1 &&
    normalizedMemory(facts[0]!.content) === normalizedMemory(text)
    ? facts[0]!
    : null;
}
