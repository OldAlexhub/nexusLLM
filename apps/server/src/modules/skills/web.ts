import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { Worker } from "node:worker_threads";
import { z } from "zod";
import { endpoint, publicLookup } from "../integrations/transport";
import { AppError } from "../shared";
import { publicFounder } from "../../../../vscode/research.cjs";
import {
  matchesSubject,
  subjectExcerpt,
  type PublicSubject,
} from "./web-subject";

export const providerSchema = z.object({
  managed: z.boolean().default(false),
  enabled: z.boolean().default(false),
  url: z.string().max(2000).default(""),
  allowPrivateProvider: z.boolean().default(false),
  language: z
    .string()
    .max(24)
    .regex(/^[a-zA-Z_-]*$/)
    .default("en"),
});
export type ResearchProvider = z.infer<typeof providerSchema>;
export const researchInput = z.object({
  readPages: z.boolean().optional(),
  operation: z.enum(["search", "open", "compare"]).default("search"),
  query: z.string().trim().min(1).max(1000).optional(),
  urls: z.array(z.string().url().max(2000)).min(1).max(4).optional(),
  timeRange: z.enum(["day", "month", "year"]).optional(),
});
export type WebSource = {
  title: string;
  url: string;
  excerpt: string;
  retrievedAt: string;
  kind: "search_snippet" | "page_excerpt";
  profileSummary?: string;
  affiliation?: string;
};
type Page = {
  title: string;
  text: string;
  profiles?: Array<{
    name: string;
    company: string;
    founder: boolean;
    roles: string[];
    topics: string[];
  }>;
};

function profileSummary(page: Page, subject: PublicSubject) {
  const match = page.profiles?.find(
    (p) =>
      p.name.toLowerCase() === subject.name.toLowerCase() &&
      matchesSubject(subject, p.name + " " + p.company),
  );
  if (!match) return;
  const list = new Intl.ListFormat("en");
  return {
    affiliation: match.company,
    summary: [
      "The public profile lists " +
        match.name +
        (match.founder ? " as the founder of " : " as working for ") +
        match.company +
        ".",
      match.roles.length
        ? "The roles listed are " + list.format(match.roles) + "."
        : "",
      match.topics.length
        ? "The profile mentions work in " + list.format(match.topics) + "."
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}

export function providerUrl(config: ResearchProvider): URL {
  if (!config.url)
    throw AppError.unavailable(
      "Web research is not configured. Open Skills & Integrations → Web research to connect SearXNG.",
    );
  let url: URL;
  try {
    url = new URL(config.url);
  } catch {
    throw AppError.invalid("Enter the SearXNG search endpoint URL.");
  }
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    !["http:", "https:"].includes(url.protocol)
  )
    throw AppError.invalid(
      "The search endpoint must be HTTP(S), with no credentials, query parameters or fragment.",
    );
  if (config.allowPrivateProvider) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    // This reviewed exception is only for the fixed search provider, never result URLs.
    if (
      !isIP(host) ||
      !(
        /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
        host === "::1"
      )
    )
      throw AppError.invalid(
        "A private search provider requires a fixed loopback or RFC1918 IP address. Metadata and link-local addresses are never allowed.",
      );
  } else endpoint(config.url);
  return url;
}

/** No redirects, cookies, proxy env, script execution or connection reuse. Public DNS is pinned. */
export async function fetchWeb(
  url: URL,
  signal: AbortSignal,
  privateProvider = false,
  jsonOnly = false,
): Promise<{ text: string; type: string }> {
  signal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const lookup = privateProvider
    ? undefined
    : await publicLookup(url.hostname, signal);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method: "GET",
        rejectUnauthorized: true,
        agent: false,
        signal,
        ...(lookup ? { lookup } : {}),
        maxHeaderSize: 8192,
        headers: {
          Accept: jsonOnly ? "application/json" : "text/html, text/plain",
          "Accept-Encoding": "identity",
          "User-Agent": "Nexus-LLM/0.2 research",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const type = String(response.headers["content-type"] ?? "")
          .split(";")[0]!
          .toLowerCase()
          .trim();
        const max = jsonOnly ? 1024 * 1024 : 512 * 1024;
        if (
          status < 200 ||
          status >= 300 ||
          String(
            response.headers["content-encoding"] ?? "identity",
          ).toLowerCase() !== "identity" ||
          !(jsonOnly
            ? type === "application/json"
            : ["text/html", "text/plain", "application/xhtml+xml"].includes(
                type,
              ))
        ) {
          response.destroy();
          reject(
            AppError.unavailable(
              `Research provider returned HTTP ${status} or an unsupported format. Redirects are not followed.${jsonOnly && status === 403 ? " Enable JSON responses in the SearXNG search formats setting." : ""}`,
            ),
          );
          return;
        }
        if (Number(response.headers["content-length"] ?? 0) > max) {
          response.destroy();
          reject(
            AppError.invalid("Research response exceeds the safe size limit."),
          );
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > max) {
            response.destroy();
            reject(
              AppError.invalid(
                "Research response exceeds the safe size limit.",
              ),
            );
          } else chunks.push(chunk);
        });
        response.once("error", () =>
          reject(
            AppError.unavailable("The research response was interrupted."),
          ),
        );
        response.once("aborted", () =>
          reject(
            AppError.unavailable("The research response was interrupted."),
          ),
        );
        response.once("end", () => {
          try {
            resolve({
              text: new TextDecoder("utf-8", { fatal: true }).decode(
                Buffer.concat(chunks),
              ),
              type,
            });
          } catch {
            reject(AppError.invalid("The page is not valid UTF-8 text."));
          }
        });
      },
    );
    request.once("error", () =>
      reject(
        AppError.unavailable(
          "Research connection failed or was cancelled. Check the provider address and network access.",
        ),
      ),
    );
    request.end();
  });
}

let parsing = 0;
async function extractPage(
  html: string,
  url: string,
  signal: AbortSignal,
): Promise<Page> {
  if (parsing >= 2)
    throw AppError.unavailable(
      "Two webpages are being processed. Retry shortly.",
    );
  parsing++;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./web-worker.mjs", import.meta.url), {
        workerData: { html, url },
        resourceLimits: {
          maxOldGenerationSizeMb: 96,
          maxYoungGenerationSizeMb: 16,
        },
      });
      let settled = false;
      const done = (error?: Error, result?: Page) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        void worker
          .terminate()
          .then(() => (error ? reject(error) : resolve(result!)));
      };
      const abort = () =>
        done(AppError.unavailable("Page extraction cancelled."));
      const timer = setTimeout(
        () =>
          done(AppError.invalid("Page extraction exceeded its time limit.")),
        5000,
      );
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      worker.once("message", (r) =>
        r.error ? done(AppError.invalid(r.error)) : done(undefined, r),
      );
      worker.once("error", () =>
        done(
          AppError.invalid(
            "The page could not be read within safe resource limits.",
          ),
        ),
      );
      worker.once("exit", () => {
        if (!settled)
          done(
            AppError.invalid(
              "The page parser stopped before returning content.",
            ),
          );
      });
    });
  } finally {
    parsing--;
  }
}

export async function research(
  config: ResearchProvider,
  input: z.infer<typeof researchInput>,
  signal: AbortSignal,
  subject?: PublicSubject,
) {
  if (!config.enabled)
    throw AppError.unavailable(
      "Live web research is unavailable. Connect and enable SearXNG in Skills & Integrations.",
    );
  const sources: WebSource[] = [];
  if (input.operation === "search") {
    if (!input.query)
      throw AppError.invalid(
        "Enter a public search query. Do not include confidential company content.",
      );
    const url = providerUrl(config);
    url.searchParams.set("q", input.query);
    url.searchParams.set("format", "json");
    url.searchParams.set("language", config.language);
    url.searchParams.set("safesearch", "1");
    if (input.timeRange) url.searchParams.set("time_range", input.timeRange);
    const response = await fetchWeb(
      url,
      signal,
      config.allowPrivateProvider,
      true,
    );
    let data: unknown;
    try {
      data = JSON.parse(response.text);
    } catch {
      throw AppError.invalid("The search provider did not return valid JSON.");
    }
    const parsed = z
      .object({
        results: z
          .array(
            z.object({
              title: z.string().max(2000),
              url: z.string().max(2000),
              content: z.string().max(20000).optional(),
            }),
          )
          .max(1000),
      })
      .safeParse(data);
    if (!parsed.success)
      throw AppError.invalid(
        "The response does not match the SearXNG search API.",
      );
    const candidates = parsed.data.results.slice(0, 12);
    if (subject) {
      const rank = (item: (typeof candidates)[number]) =>
        Number(
          matchesSubject(subject, item.title + " " + (item.content ?? "")),
        ) *
          2 +
        Number(matchesSubject({ name: subject.name }, item.title));
      candidates.sort((left, right) => rank(right) - rank(left));
      // A known public product page is an additional candidate, never evidence
      // on its own. Fetch and verify it exactly like any other search result.
      if (
        subject.name === publicFounder.name &&
        subject.company === publicFounder.company
      )
        candidates.unshift({
          title: subject.name + " · " + subject.company,
          url: publicFounder.url,
        });
    }
    for (const result of candidates) {
      if (
        subject &&
        !matchesSubject(
          { name: subject.name },
          result.title + " " + (result.content ?? ""),
        )
      )
        continue;
      try {
        const sourceUrl = endpoint(result.url);
        if (sources.some((source) => source.url === sourceUrl.href)) continue;
        await publicLookup(sourceUrl.hostname, signal);
        sources.push({
          title: result.title.slice(0, 200),
          url: sourceUrl.href,
          excerpt: (result.content ?? "")
            .replace(/<[^>]*>/g, " ")
            .slice(0, 1200),
          retrievedAt: new Date().toISOString(),
          kind: "search_snippet",
        });
      } catch {
        signal.throwIfAborted();
        continue;
      }
      if (sources.length === (subject ? 3 : 5)) break;
    }
    if (input.readPages)
      for (const source of sources.slice(0, subject ? 3 : 2)) {
        try {
          const page = await fetchWeb(new URL(source.url), signal);
          const parsed: Page =
            page.type === "text/plain"
              ? { title: source.title, text: page.text }
              : await extractPage(page.text, source.url, signal);
          if (subject) {
            const profile = profileSummary(parsed, subject);
            if (profile) {
              source.affiliation = profile.affiliation;
              source.profileSummary = profile.summary;
              source.excerpt = profile.summary;
              source.kind = "page_excerpt";
              continue;
            }
          }
          if (
            subject &&
            parsed.profiles?.some((p) =>
              matchesSubject({ name: subject.name }, p.name),
            )
          )
            continue;
          const excerpt = subject
            ? subjectExcerpt(subject, parsed.text)
            : parsed.text.slice(0, 8000);
          if (excerpt?.trim()) {
            source.excerpt = excerpt;
            source.kind = "page_excerpt";
          }
        } catch {
          signal.throwIfAborted(); /* Restrictions and unavailable pages remain accurately labeled snippets. */
        }
      }
    if (subject) {
      // A search title (including a curated URL) cannot substantiate identity.
      const pages = sources.filter(
        (source, index) =>
          source.kind === "page_excerpt" &&
          !sources
            .slice(0, index)
            .some(
              (other) =>
                other.kind === "page_excerpt" &&
                other.excerpt === source.excerpt &&
                new URL(other.url).hostname === new URL(source.url).hostname,
            ),
      );
      sources.splice(0, sources.length, ...pages);
    }
  } else {
    if (!input.urls?.length)
      throw AppError.invalid("Choose public HTTPS webpages to read.");
    for (const raw of input.urls) {
      const url = endpoint(raw),
        response = await fetchWeb(url, signal);
      const parsed =
        response.type === "text/plain"
          ? { title: url.hostname, text: response.text.slice(0, 12000) }
          : await extractPage(response.text, url.href, signal);
      if (!parsed.text.trim())
        throw AppError.invalid(
          "This webpage has no readable public content. It may require JavaScript or a login.",
        );
      sources.push({
        title: parsed.title.slice(0, 200),
        url: url.href,
        excerpt: parsed.text.slice(0, 9000),
        retrievedAt: new Date().toISOString(),
        kind: "page_excerpt",
      });
    }
  }
  return {
    sources,
    text: sources.length
      ? sources
          .map(
            (s, i) =>
              `[${i + 1}] **${s.title.replace(/[\[\]<>]/g, "")}**\n\n${s.excerpt}\n\nSource: ${s.url}\nRetrieved: ${s.retrievedAt} · ${s.kind === "search_snippet" ? "Search snippet; page not opened" : "Page excerpt"}`,
          )
          .join("\n\n---\n\n")
      : "The configured provider returned no supported public results. No answer or citation has been invented.",
    disclosure: subject
      ? "The public search used " +
        input.query +
        ". A public name or organization may come from the recent discussion. No messages, documents or saved memories were attached."
      : "Only the explicit query or URL is sent; conversation history, company documents and memory are not appended.",
  };
}
