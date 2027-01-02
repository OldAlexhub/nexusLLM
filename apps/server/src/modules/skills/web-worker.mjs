import { parentPort, workerData } from "node:worker_threads";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
try {
  const { document } = parseHTML(workerData.html);
  // Public JSON-LD is inert data. Read only a bounded set of profile fields.
  // No script execution, external contexts, contact details or nested links.
  const profiles = [];
  const clean = (value) =>
    typeof value === "string" &&
    value.length <= 100 &&
    !/[\x00-\x1f<>@\x60\\\[\]{}]/.test(value)
      ? value.trim()
      : "";
  const strings = (value) =>
    (Array.isArray(value) ? value : [value])
      .slice(0, 6)
      .map(clean)
      .filter(Boolean);
  for (const node of Array.from(
    document.querySelectorAll('script[type="application/ld+json"]'),
  ).slice(0, 8)) {
    if (node.textContent.length > 64000) continue;
    try {
      const data = JSON.parse(node.textContent);
      const records = Array.isArray(data)
        ? data
        : Array.isArray(data?.["@graph"])
          ? data["@graph"]
          : [data];
      for (const row of records.slice(0, 32)) {
        if (row?.["@type"] !== "Person" || profiles.length >= 4) continue;
        const name = clean(row.name),
          company = clean(row.worksFor?.name);
        if (!name || !company) continue;
        const founder = records
          .slice(0, 32)
          .some(
            (org) =>
              org?.["@type"] === "Organization" &&
              clean(org.name) === company &&
              clean(org.founder?.name ?? org.founder) === name,
          );
        profiles.push({
          name,
          company,
          founder,
          roles: strings(row.jobTitle),
          topics: strings(row.knowsAbout),
        });
      }
    } catch {
      /* Invalid metadata must not hide the readable page. */
    }
  }
  // Parsing only: no browser, scripts, external resources, or authenticated state.
  for (const node of document.querySelectorAll(
    "script,style,iframe,object,embed,form,svg,nav,footer",
  ))
    node.remove();
  const title =
    document.querySelector("title")?.textContent ||
    new URL(workerData.url).hostname;
  const fallback = (document.body?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
  const article = new Readability(document, {
    charThreshold: 100,
    maxElemsToParse: 12000,
  }).parse();
  parentPort.postMessage({
    profiles,
    title: article?.title || title,
    text: (article?.textContent || fallback)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 12000),
  });
} catch {
  parentPort.postMessage({
    error: "The webpage could not be converted to readable text.",
  });
}
