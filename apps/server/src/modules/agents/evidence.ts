const normalized = (text: string) =>
  text.normalize("NFKC").replace(/\s+/g, " ").trim();
const canonicalNumber = (value: string) => {
  // Normalize unambiguous thousands separators only; a comma may be a decimal mark.
  const clean = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(value)
    ? value.replace(/,/g, "")
    : value;
  if (clean.includes(",")) return clean;
  if (clean.split(".").length > 2) return clean;
  const [integer = "0", decimal = ""] = clean.split(".");
  const fraction = decimal.replace(/0+$/, "");
  return integer.replace(/^0+(?=\d)/, "") + (fraction ? `.${fraction}` : "");
};
const numbers = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map(canonicalNumber);
type Claim = { text: string; quote: string };
type Source = { text: string; title: string; filename?: string };

export function sourceContainsQuote(text: string, quote: string): boolean {
  const source = normalized(text),
    passage = normalized(quote);
  if (!passage) return false;
  for (
    let at = source.indexOf(passage);
    at >= 0;
    at = source.indexOf(passage, at + 1)
  ) {
    const before = source.slice(Math.max(0, at - 2), at);
    const after = source.slice(at + passage.length, at + passage.length + 2);
    // A substring ending in "$4" or "$4." is not a quote of a "$4.64" rate.
    const cutsStart =
      (/^\d/.test(passage) && /(?:\d|\d[.,])$/.test(before)) ||
      (/^[.,]\d/.test(passage) && /\d$/.test(before));
    const cutsEnd =
      (/\d$/.test(passage) && /^(?:\d|[.,]\d)/.test(after)) ||
      (/\d[.,]$/.test(passage) && /^\d/.test(after));
    if (!cutsStart && !cutsEnd) return true;
  }
  return false;
}

/** Do not turn authority to approve exceptions into a mandatory approval step. */
export function approvalRequirementSupported(claim: Claim): boolean {
  const requires =
    /\b(?:requires?|required|needs?|must|only (?:after|with))\b[^.!?]{0,100}\b(?:approval|authorization|permission|approved|authorized)\b|\b(?:approval|authorization|permission)\b[^.!?]{0,100}\b(?:required|needed|mandatory|necessary)\b/i;
  if (!requires.test(claim.text)) return true;
  const negative = /\b(?:no|not|never|without|unnecessary)\b/i;
  const exception = /\b(?:exceptions?|waivers?|special cases?)\b/i;
  return [
    ...new Intl.Segmenter("en", { granularity: "sentence" }).segment(
      claim.quote,
    ),
  ].some(
    ({ segment }) =>
      (requires.test(segment) ||
        /\bwith\b(?:\s+\w+){0,5}\s+approval\b/i.test(segment)) &&
      negative.test(segment) === negative.test(claim.text) &&
      (!exception.test(segment) || exception.test(claim.text)),
  );
}

/** Mechanical checks supplement the semantic verifier; neither source text nor models authorize actions. */
export function claimEvidenceIssue(
  claim: Claim,
  source: Source,
): string | null {
  if (!sourceContainsQuote(source.text, claim.quote))
    return "The quote is not an exact passage from this source.";
  const metadata = `${source.title} ${source.filename ?? ""}`;
  const identifiers = new Set(numbers(metadata));
  const prose = claim.text.replace(
    /\b(?:division|div|version|year)\s*(\d+)\b/gi,
    (match, value: string) =>
      identifiers.has(canonicalNumber(value)) ? "" : match,
  );
  const evidenceNumbers = new Set(numbers(claim.quote));
  const missingNumbers = [
    ...new Set(numbers(prose).filter((value) => !evidenceNumbers.has(value))),
  ];
  if (missingNumbers.length)
    return `The claim's numbers or thresholds ${missingNumbers.join(", ")} are absent from its quote. Remove those values from the claim, or extend the exact contiguous quote if this same source explicitly supports them. Never round boundaries or take amounts from another source.`;
  const acronyms = metadata.match(/\b[A-Z][A-Z0-9]{1,9}\b/g) ?? [];
  for (const acronym of acronyms) {
    if (
      new RegExp(
        `\\b${acronym}\\s+(?:means|stands for|refers to|is short for|is (?:a|an|the))\\b`,
        "i",
      ).test(claim.text) &&
      !new RegExp(`\\b${acronym}\\b`, "i").test(claim.quote)
    )
      return "The quote does not explicitly define this acronym. Explain the documented concept without asserting an acronym expansion.";
  }
  return null;
}
