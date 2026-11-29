#!/usr/bin/env node
// Export tensor metadata, not weights, so offline simulation can be reproduced without loading a model.
import { createReadStream, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { createHash } from "node:crypto";
import { readGguf, modelFacts } from "../../apps/server/src/modules/engine/gguf.ts";
import { expertLayout } from "./model.mjs";
const [model, out] = process.argv.slice(2);
if (!model || !out) throw new Error("usage: node --import tsx export-layout.mjs MODEL OUT");
const all = readGguf(model), facts = modelFacts(all);
const info = { dataOffset: all.dataOffset, tensors: all.tensors };
expertLayout(info, facts);
const h = createHash("sha256");
for await (const bytes of createReadStream(model)) h.update(bytes);
writeFileSync(out, JSON.stringify({ version: 1, model: basename(model), sha256: h.digest("hex"), info, facts }, null, 2));
