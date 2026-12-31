import { library } from "../../apps/server/src/modules/evaluation/library.ts";
import { digest } from "../../apps/server/src/modules/evaluation/definition.ts";
import { items } from "./verification-cases.mjs";
export const blind = [
  ...new Map(
    library
      .filter(
        (c) =>
          c.partition === "protected" &&
          ["number", "normalized", "uncertainty"].includes(c.method) &&
          !c.confidence,
      )
      .map((c) => [c.subcategory, c]),
  ).values(),
].slice(0, 20);
export const fullHash = digest(items.concat(blind));
export const redact = (rows) =>
  rows.map((r, i) =>
    i < items.length
      ? r
      : {
          ...r,
          reason: "Protected",
          evidence: Object.fromEntries(
            Object.entries(r.evidence).filter(
              ([, v]) => typeof v === "boolean",
            ),
          ),
        },
  );
