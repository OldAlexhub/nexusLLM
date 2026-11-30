import { parentPort, workerData } from "node:worker_threads";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
try {
  const { document } = parseHTML(workerData.html);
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
