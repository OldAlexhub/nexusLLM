import { createHash } from "node:crypto";
/** Whole-file unified diffs preserve exact source bytes, including CRLF and missing final newlines. */
export function gitDiff(
  path: string,
  before: string | null,
  after: string | null,
) {
  if (before === after) return "";
  const lines = (text: string | null) =>
    text === null || text === ""
      ? []
      : text.endsWith("\n")
        ? text.slice(0, -1).split("\n")
        : text.split("\n");
  const old = lines(before),
    next = lines(after);
  let out = `diff --git ${JSON.stringify("a/" + path)} ${JSON.stringify("b/" + path)}\n`;
  if (before === null) out += "new file mode 100644\n";
  if (after === null) out += "deleted file mode 100644\n";
  const blob = (text: string | null) =>
    text === null
      ? "0000000"
      : createHash("sha1")
          .update(`blob ${Buffer.byteLength(text)}\0`)
          .update(text)
          .digest("hex")
          .slice(0, 7);
  out += `index ${blob(before)}..${blob(after)}${before !== null && after !== null ? " 100644" : ""}\n`;
  if (!old.length && !next.length) return out;
  out += `--- ${before === null ? "/dev/null" : JSON.stringify("a/" + path)}\n+++ ${after === null ? "/dev/null" : JSON.stringify("b/" + path)}\n`;
  out += `@@ -${old.length ? 1 : 0},${old.length} +${next.length ? 1 : 0},${next.length} @@\n`;
  for (const [text, rows, prefix] of [
    [before, old, "-"],
    [after, next, "+"],
  ] as const) {
    for (const line of rows) out += prefix + line + "\n";
    if (rows.length && !text!.endsWith("\n"))
      out += "\\ No newline at end of file\n";
  }
  return out;
}
