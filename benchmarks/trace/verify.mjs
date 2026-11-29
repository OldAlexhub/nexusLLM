// Full-vocabulary logits immediately before each greedy sample. Fail closed on partial/empty output.
export async function runCheckedSequence(run, argsList, gen) {
  const runs = [];
  for (const args of argsList) {
    const r = await run(args);
    runs.push(r);
    if (r.code !== 0 || r.aborted || !r.summary || r.summary.gen_tokens !== gen || !r.summary.text_bytes || !r.textSha256) return { runs, complete: false };
  }
  return { runs, complete: runs.length > 0 };
}

export function compareLogits(a, b, expectedTokens, atol = 1e-6, rtol = 1e-6) {
  const parse = (buf) => {
    if (buf.length < 8 || buf.toString("ascii", 0, 4) !== "NXLG") throw new Error("invalid logit artifact");
    const vocab = buf.readUInt32LE(4);
    const stride = 4 + 4 * vocab;
    if (!vocab || buf.length !== 8 + stride * expectedTokens || !expectedTokens) throw new Error("incomplete logit artifact");
    return { vocab, stride };
  };
  const x = parse(a), y = parse(b);
  if (x.vocab !== y.vocab) throw new Error("vocabulary mismatch");
  let maxAbs = 0, tokenMismatches = 0, outsideTolerance = 0;
  for (let i = 0; i < expectedTokens; i++) {
    const off = 8 + i * x.stride;
    if (a.readInt32LE(off) !== b.readInt32LE(off)) tokenMismatches++;
    for (let j = 0; j < x.vocab; j++) {
      const av = a.readFloatLE(off + 4 + j * 4), bv = b.readFloatLE(off + 4 + j * 4);
      if (!Number.isFinite(av) || !Number.isFinite(bv)) throw new Error("nonfinite logits");
      const delta = Math.abs(av - bv);
      maxAbs = Math.max(maxAbs, delta);
      if (delta > atol + rtol * Math.abs(av)) outsideTolerance++;
    }
  }
  return { tokens: expectedTokens, vocab: x.vocab, tokenMismatches, outsideTolerance, maxAbs, atol, rtol, byteIdentical: a.equals(b), pass: !tokenMismatches && !outsideTolerance };
}
