export interface Chunk {
  ord: number;
  heading: string;
  text: string;
}

/**
 * Heading-aware chunking. Markdown headings become the chunk's section path ("Refunds › Eligibility"), so citations
 * can name the section. Paragraphs are packed up to `target` characters; oversized paragraphs are split on sentence
 * boundaries. A short overlap from the previous chunk preserves context across boundaries.
 */
export function chunkText(
  text: string,
  opts: {
    target?: number;
    max?: number;
    overlap?: number;
    format?: string;
  } = {},
): Chunk[] {
  const target = opts.target ?? 1100;
  const max = opts.max ?? 1800;
  const overlap = opts.overlap ?? 160;
  const lines = text.split("\n");
  const sections: { path: string; body: string[] }[] = [];
  const stack: string[] = [];
  let current = { path: "", body: [] as string[] };
  const inCode = opts.format === "code";

  for (const line of lines) {
    const m = inCode ? null : line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) {
      if (current.body.join("").trim()) sections.push(current);
      const level = m[1]!.length;
      stack.length = level - 1;
      stack[level - 1] = m[2]!.trim();
      current = { path: stack.filter(Boolean).join(" › "), body: [] };
    } else current.body.push(line);
  }
  if (current.body.join("").trim()) sections.push(current);

  const chunks: Chunk[] = [];
  for (const s of sections) {
    const paragraphs = s.body
      .join("\n")
      .split(inCode ? /\n{2,}(?=\S)/ : /\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .flatMap((p) => (p.length <= max ? [p] : splitLong(p, target)));
    let buf = "";
    let tail = "";
    const flush = () => {
      if (!buf.trim()) return;
      chunks.push({
        ord: chunks.length,
        heading: s.path,
        text: (tail ? `…${tail} ` : "") + buf.trim(),
      });
      tail =
        overlap > 0 && buf.length > overlap
          ? buf.slice(-overlap).replace(/^\S*\s/, "")
          : "";
      buf = "";
    };
    for (const p of paragraphs) {
      if (buf && buf.length + p.length + 2 > target) flush();
      buf += (buf ? "\n\n" : "") + p;
    }
    flush();
  }
  return chunks;
}

function splitLong(p: string, target: number): string[] {
  // The old regex skipped unterminated lines and decimal suffixes in PDF/table text.
  // Segmenter partitions the entire string, including line breaks and numbers.
  const sentences = new Intl.Segmenter("en", {
    granularity: "sentence",
  }).segment(p);
  const out: string[] = [];
  let buf = "";
  for (const { segment: s } of sentences) {
    if (buf && buf.length + s.length > target)
      (out.push(buf.trim()), (buf = ""));
    if (s.length > target * 1.5) {
      for (let i = 0; i < s.length; i += target)
        out.push(s.slice(i, i + target).trim());
      continue;
    }
    buf += s;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
