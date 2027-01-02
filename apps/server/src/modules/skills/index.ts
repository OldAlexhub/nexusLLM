import {divisionOpener,sourceQuery,divisions} from "../knowledge/references";
import { declinesWeb, webQuery } from "../../../../vscode/research.cjs";
import { runSandbox } from "../coding/sandbox";
import { requestsR } from "./science-intent";
import { z } from "zod";
import type { AppContext } from "../../context";
import { agentConfigSchema, type AgentConfig } from "../agents";
import { boundariesSchema, boundaryRefusal } from "../agents/boundaries";
import { SemanticPolicy } from "../agents/semantic-policy";
import type { Citation } from "../chat";
import { complete } from "../chat/inference";
import { fromJson, toJson } from "../db";
import { extractRememberRequest, type MemoryAccess } from "../memory";
import {
  can,
  type Permission,
  type PlatformRole,
  type TenantRole,
} from "../security";
import { AppError, newId, nowIso } from "../shared";
import {
  clockContext,
  dateTool,
  localIntent,
  mathInput,
  mathTool,
  timeInput,
  validTimeZone,
} from "./local";
import {
  providerSchema,
  providerUrl,
  research,
  researchInput,
  type ResearchProvider,
} from "./web";
import { analysisMarkdown, analyzeTable, chartSvg, readTables } from "./data";
import { exportInput, renderFile, storeFile } from "./files";
import { scienceInput } from "./science";
import { scienceSkill } from "./science-skill";
import { mediaInput, mediaSkill } from "./media";
import { reviewWeb } from "../reasoning/evidence";
import { researchAnswer } from "./research-answer";
import { personLookup } from "./web-subject";
import { desktopIntent } from "./desktop";
import type { NamedSource } from "../knowledge";
import {
  completeSkill,
  inferenceMeter,
  meter,
  skillUsage,
  type InferenceMeter,
} from "./inference-budget";

export interface SkillScope {
  inlineCheck?: boolean;
  inlineTypes?: boolean;
  checks?: {
    deep: boolean;
    spend: (id: string) => void;
    remaining: () => number;
    retry: () => boolean;
  };
  manualOnly?: boolean;
  blockedAutomatic?: string[];
  editorImage?: { filename: string; content: Buffer };
  /** Set only by the Studio microphone endpoint, never by skill arguments. */
  voiceTurn?: { recording?: Buffer; reply?: Buffer };
  /** Server-owned generated-token budget across classification and skill inference. */
  tokenBudget?: number;
  [inferenceMeter]?: InferenceMeter;
  policyHistory?: Array<{ role: string; content: string }>;
  tenantId: string;
  userId?: string | null;
  apiKeyId?: string | null;
  agentId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  config?: AgentConfig | null;
  kbIds?: string[];
  /** Studio-selected model for document answers outside a configured specialist. */
  modelId?: string | null;
  memoryAccess?: MemoryAccess | null;
  /** Trusted request-layer confirmation, never read from model-proposed arguments. */
  approved?: boolean;
  allowResearch?: boolean;
  signal: AbortSignal;
}
export type SkillFile = {
  id: string;
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  url: string;
};
export interface SkillResult {
  text: string;
  data?: unknown;
  citations?: Citation[];
  files?: SkillFile[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  } | null;
  model?: string;
  adapterId?: string | null;
  status?: "complete" | "needs_review";
  nextAction?: { page: string; label: string };
  desktop?: { task: string; slug?: string };
  runId?: string;
  skill?: string;
}
type Definition = {
  id: string;
  name: string;
  description: string;
  schema: z.ZodType;
  permissions: Permission[];
  configuration: string[];
  timeoutMs: number;
  approval: string;
  run: (input: any, scope: SkillScope) => Promise<SkillResult>;
};
type Dependencies = Pick<
  AppContext,
  | "db"
  | "settings"
  | "audit"
  | "rateLimiter"
  | "knowledge"
  | "memory"
  | "attachments"
  | "integrations"
  | "mcp"
  | "databaseTools"
  | "coding"
  | "automation"
  | "agents"
  | "chat"
  | "models"
  | "engine"
  | "studioRuntimes"
  | "managedSearch"
>;
const objectInput = z.object({ query: z.string().max(6000).default("") });
const artifactSchema = exportInput
  .omit({ format: true })
  .extend({ format: exportInput.shape.format.exclude(["svg"]) });
export const invocationSchema = z.object({
  id: z.string().max(80),
  input: z.record(z.string(), z.unknown()).default({}),
});
export const preferencesSchema = z.object({
  timeZone: z.string().max(100),
  researchEnabled: z.boolean().default(false),
  companion: z
    .object({
      name: z.string().trim().max(80),
      creator: z.boolean(),
      preferences: z.string().trim().max(500),
    })
    .optional(),
});
const CORE = [
  "time",
  "calculate",
  "knowledge",
  "documents",
  "data",
  "science",
  "ocr",
  "vision",
  "transcribe",
  "speak",
  "export",
  "memory",
  "communication",
  "coding",
  "automation",
  "administration",
  "research",
  "http",
  "mcp",
  "database",
  "specialist",
];

/** Registered application code only. No uploaded JavaScript, shell, arbitrary SQL or executable plugins. */
export function legacyResearchIntent(query: string) {
  if (declinesWeb(query)) return false;
  if (webQuery(query)) return true;
  return /\b(search (?:the )?(?:web|internet)|web search|look (?:it |this )?up|find (?:current|recent|sources|information)|browse (?:the )?(?:web|internet)|(?:latest|current|today'?s|recent) (?:news|events|weather|headlines|price|exchange rate)|weather|forecast|what(?:'s| is) happening|read (?:this |the )?(?:page|website|article)|compare (?:these |the )?(?:sources|pages|articles))\b|https:\/\/|(?:ابحث|الطقس|أخبار اليوم|آخر الأخبار)/i.test(
    query,
  );
}

export class Skills {
  private semantic: SemanticPolicy;
  private authorizedScopes = new WeakSet<SkillScope>();
  private definitions = new Map<string, Definition>();
  private active = new Map<string, number>();
  constructor(private readonly ctx: Dependencies) {
    this.semantic = new SemanticPolicy(ctx);
    const register = (
      d: Omit<
        Definition,
        "timeoutMs" | "approval" | "configuration" | "permissions"
      > &
        Partial<
          Pick<
            Definition,
            "timeoutMs" | "approval" | "configuration" | "permissions"
          >
        >,
    ) =>
      this.register({
        timeoutMs: 30000,
        approval: "Read-only; no sensitive side effects",
        configuration: [],
        permissions: ["chat.use"],
        ...d,
      });
    register({
      id: "time",
      name: "Date and time",
      description:
        "Server clock, configured time zones, date arithmetic and calendar calculations.",
      schema: timeInput,
      run: async (input, s) => {
        const result = dateTool(
          input,
          (await this.preferences(s.tenantId, s.userId)).timeZone,
        );
        return { text: result.text, data: result };
      },
    });
    register({
      id: "calculate",
      name: "Mathematics",
      description:
        "Bounded arithmetic, percentages, unit conversions and descriptive statistics.",
      schema: mathInput,
      run: async (input) => {
        const result = mathTool(input);
        return { text: result.text, data: result };
      },
    });
    register({
      id: "research",
      name: "Web research and current information",
      description:
        "SearXNG search, public page excerpts and source comparison with URLs and retrieval times.",
      schema: researchInput,
      timeoutMs: 180000,
      configuration: [
        "Enabled SearXNG provider",
        "Explicit permission to send the query or URL",
      ],
      run: async (input, s) => {
        if (
          !s.allowResearch ||
          s.config?.boundaries?.allowExternalResearch === false
        )
          throw AppError.forbidden(
            "External research is disabled for this conversation or project. Review its research permission first.",
          );
        const lookup =
          input.operation === "search" && input.query
            ? personLookup(
                input.query,
                s.userId &&
                  s.conversationId &&
                  !s.config &&
                  !s.apiKeyId &&
                  !s.projectId &&
                  !s.agentId &&
                  !s.kbIds?.length
                  ? s.policyHistory
                  : [],
              )
            : undefined;
        if (lookup === null)
          return {
            text: "Who should I look up? Please give me a public name or organization so I can search for the right match.",
            status: "needs_review",
            data: { sources: [], clarification: true },
          };
        if (lookup) input = { ...input, query: lookup.query, readPages: true };
        const provider = await this.provider();
        if (provider.managed) {
          provider.url = await this.ctx.managedSearch.ensure();
          provider.allowPrivateProvider = true;
        }
        const result = await research(
          provider,
          input,
          s.signal,
          lookup?.subject,
        );
        if (
          !lookup &&
          s.checks &&
          input.query &&
          input.operation === "search" &&
          input.readPages
        ) {
          const query = input.query;
          const review = reviewWeb(result.sources, query);
          if (
            !review.enough &&
            s.checks.deep &&
            s.checks.remaining() &&
            s.checks.retry()
          ) {
            s.checks.spend("research");
            try {
              const next = await research(
                provider,
                {
                  ...input,
                  query:
                    query.slice(0, 940) +
                    " official primary source effective date",
                },
                s.signal,
              );
              const combined = [...result.sources, ...next.sources].sort(
                (a, b) =>
                  Number(a.kind !== "page_excerpt") -
                  Number(b.kind !== "page_excerpt"),
              );
              const sources = combined
                .filter(
                  (v, i) => combined.findIndex((x) => x.url === v.url) === i,
                )
                .slice(0, 6);
              if (sources.length) result.sources = sources;
            } catch {
              s.signal.throwIfAborted();
            }
          }
        }
        if (input.operation === "search" && input.query && input.readPages) {
          const pages = reviewWeb(result.sources, input.query).pages;
          if (!pages.length) {
            const target = lookup
              ? " for " +
                lookup.subject.name +
                (lookup.subject.company
                  ? " (" + lookup.subject.company + ")"
                  : "")
              : "";
            const text =
              "I couldn't verify any relevant web pages" +
              target +
              ". I left out unrelated results and unopened snippets." +
              (lookup
                ? " Another public affiliation or a specific topic could narrow the search."
                : "");
            return {
              text,
              status: "needs_review",
              data: { ...result, text, sources: [] },
              citations: [],
            };
          }
          if (
            lookup &&
            !lookup.subject.company &&
            pages.length > 1 &&
            new Set(
              pages
                .map((page) => page.affiliation?.toLowerCase())
                .filter(Boolean),
            ).size > 1
          )
            return {
              text:
                "I found different profiles for " +
                lookup.subject.name +
                ". Which organization or field do you mean?",
              status: "needs_review",
              data: { sources: [], clarification: true },
              citations: [],
            };
          result.sources = pages;
          result.text = pages
            .map(
              (v, i) =>
                "[" +
                (i + 1) +
                "] " +
                v.title.replace(/[\[\]<>]/g, "") +
                "\n\n" +
                v.excerpt.slice(0, 650) +
                "\n\n" +
                v.url,
            )
            .join("\n\n");
        }
        const hasPage = result.sources.some(
          (source) => source.kind === "page_excerpt",
        );
        const profile = result.sources.findIndex(
          (source) => source.profileSummary,
        );
        const answer =
          profile >= 0
            ? result.sources[profile]!.profileSummary +
              " [" +
              (profile + 1) +
              "]"
            : !hasPage || meter(s).remaining < 32
              ? null
              : await researchAnswer(
                  this.ctx,
                  result.sources,
                  input.query ??
                    `Read and compare these sources: ${input.urls?.join(", ")}`,
                  s,
                );
        return {
          status: hasPage ? "complete" : "needs_review",
          text: lookup
            ? (answer ??
              "I found " +
                lookup.subject.name +
                " in these public sources.\n\n" +
                result.text)
            : answer
              ? answer + "\n\nSources and retrieved evidence:\n\n" + result.text
              : result.text,
          data: result,
          citations: result.sources.map((source, i) => ({
            index: i + 1,
            documentId: `web:${i + 1}`,
            title: source.title,
            section: source.kind,
            version: 1,
            excerpt: source.excerpt.slice(0, 280),
            url: source.url,
            retrievedAt: source.retrievedAt,
          })),
        };
      },
    });
    register({
      id: "knowledge",
      name: "Company knowledge",
      description:
        "Search only authorized document collections with source versions and citations.",
      schema: objectInput,
      permissions: ["chat.use", "knowledge.read"],
      run: async (input, s) => {
        const ids = s.config?.knowledgeBaseIds ?? s.kbIds ?? [];
        const hits = await this.ctx.knowledge.search(
          s.tenantId,
          ids,
          input.query,
          6,
          s.signal,
        );
        return {
          text: hits.length
            ? hits
                .map(
                  (h, i) =>
                    `[${i + 1}] ${h.title} (version ${h.version})\n\n${h.text}`,
                )
                .join("\n\n")
            : "No matching approved source was found.",
          citations: hits.map((h, i) => ({
            index: i + 1,
            documentId: h.documentId,
            title: h.title,
            section: h.heading,
            version: h.version,
            excerpt: h.text.slice(0, 280),
          })),
        };
      },
    });
    register({
      id: "documents",
      name: "Documents",
      description:
        "Read, search and compare the current conversation's uploaded documents.",
      schema: objectInput,
      configuration: ["Attachments in this conversation"],
      run: async (input, s) => {
        this.privateConversation(s);
        const hits = await this.ctx.attachments.search(
          s.tenantId,
          s.userId!,
          s.conversationId!,
          input.query,
          8,
        );
        return {
          text: hits.length
            ? hits
                .map((h, i) => `[${i + 1}] ${h.title}\n\n${h.text}`)
                .join("\n\n")
            : "Attach a supported document to this conversation first.",
          citations: hits.map((h, i) => ({
            index: i + 1,
            documentId: h.documentId,
            title: h.title,
            section: h.heading,
            version: h.version,
            excerpt: h.text.slice(0, 280),
          })),
        };
      },
    });
    register({
      id: "data",
      name: "Data analytics and charts",
      description:
        "Measure actual CSV/TSV/Excel cells, missing values, duplicates, statistics and frequency charts.",
      schema: z.object({
        attachmentId: z.string().max(100).optional(),
        sheet: z.number().int().min(0).max(29).default(0),
        column: z.number().int().min(0).max(255).optional(),
        chart: z.boolean().default(true),
      }),
      configuration: ["A CSV, TSV or XLSX attachment"],
      run: async (input, s) => {
        this.privateConversation(s);
        const files = await this.ctx.attachments.list(
          s.tenantId,
          s.userId!,
          s.conversationId!,
        );
        const id =
          input.attachmentId ??
          files.find((f) => /\.(csv|tsv|xlsx)$/i.test(f.filename))?.id;
        if (!id)
          throw AppError.invalid(
            "Attach a CSV, TSV or Excel .xlsx file before analyzing data.",
          );
        const file = await this.ctx.attachments.download(
          s.tenantId,
          s.userId!,
          s.conversationId!,
          id,
        );
        const tables = await readTables(file.filename, file.content),
          table = tables[input.sheet];
        if (!table)
          throw AppError.invalid("That workbook sheet is not available.");
        const analysis = analyzeTable(table),
          artifacts: SkillFile[] = [];
        if (
          input.chart &&
          analysis.rows &&
          analysis.columns.some((c) => c.top.length)
        )
          artifacts.push(
            await storeFile(this.ctx.db, s, {
              name: "data-frequency-chart.svg",
              mime: "image/svg+xml",
              content: Buffer.from(chartSvg(analysis, input.column)),
            }),
          );
        return {
          text: analysisMarkdown(analysis),
          data: {
            analysis,
            source: { id, filename: file.filename, sha256: file.sha256 },
            sheets: tables.map((t) => t.name),
          },
          files: artifacts,
          citations: [
            {
              index: 1,
              documentId: id,
              title: file.filename,
              section: table.name,
              version: 1,
              excerpt: `Computed from ${analysis.rows} data rows; source SHA-256 ${file.sha256}.`,
            },
          ],
        };
      },
    });
    for (const [id, name, description] of [
      [
        "ocr",
        "English & Arabic OCR",
        "Extract text from images and scanned PDFs locally.",
      ],
      [
        "vision",
        "Image understanding",
        "Describe and interpret images with a small local vision model.",
      ],
      [
        "transcribe",
        "Speech transcription",
        "Transcribe local audio recordings in English, Arabic and other supported languages.",
      ],
      [
        "speak",
        "Read aloud",
        "Create a private speech recording with the installed English voice.",
      ],
    ] as const)
      register({
        id,
        name,
        description,
        schema: mediaInput,
        timeoutMs: 300000,
        configuration: ["Installed local capability runtime"],
        run: (input, s) => mediaSkill(this.ctx, id, input, s),
      });
    register({
      id: "science",
      name: "Python & R data science",
      description:
        "Run local analysis, cleaning, statistics, regression, forecasting and machine learning on authorized data. Download the executed code and actual results.",
      schema: scienceInput,
      timeoutMs: 300000,
      configuration: [
        "Installed Python & R runtime",
        "A spreadsheet attachment or a selected approved database lookup",
      ],
      run: (input, s) => scienceSkill(this.ctx, input, s),
    });
    register({
      id: "export",
      name: "Create files",
      description:
        "Download PDF, Word, Excel, CSV, PowerPoint, text, Markdown, JSON and code files. Files are generated locally, never executed.",
      schema: artifactSchema,
      timeoutMs: 30000,
      approval: "Creates a private downloadable file; no external publication",
      run: async (input, s) => {
        const file = await storeFile(
          this.ctx.db,
          s,
          await renderFile(input, s.signal),
        );
        return {
          text: `Created **${file.filename}** (${file.size.toLocaleString("en-US")} bytes).`,
          files: [file],
        };
      },
    });
    register({
      id: "memory",
      name: "Approved memory",
      description:
        "Retrieve approved information. Saving, editing and consolidation use the reviewed Memory workflow.",
      schema: objectInput,
      permissions: ["chat.use", "memory.read"],
      run: async (input, s) => {
        if (
          s.conversationId &&
          (await this.ctx.db.get(
            "SELECT 1 FROM conversations WHERE id=? AND tenant_id=? AND temporary",
            [s.conversationId, s.tenantId],
          ))
        )
          throw AppError.forbidden("Memory is off for this conversation.");
        if (s.config?.memory === "none")
          throw AppError.forbidden("Memory is disabled for this project.");
        const access =
          s.memoryAccess !== undefined
            ? s.memoryAccess
            : !s.apiKeyId && s.userId
              ? {
                  tenantId: s.tenantId,
                  userId: s.userId,
                  projectId: s.projectId ?? null,
                }
              : null;
        if (!access)
          throw AppError.forbidden(
            "No authorized memory scope is attached to this request.",
          );
        const memories = await this.ctx.memory.retrieve(
          access,
          input.query,
          8,
          s.signal,
        );
        return {
          text: memories.length
            ? memories.map((m) => `- ${m.content}`).join("\n")
            : "No matching approved memory was found.",
          data: memories.map((m) => ({ id: m.id, content: m.content })),
          nextAction: {
            page: "Memory",
            label: "Review or update approved memories",
          },
        };
      },
    });
    for (const [id, name, key] of [
      ["http", "REST API integrations", "integrationIds"],
      ["mcp", "MCP tools", "mcpToolIds"],
      ["database", "Authorized database lookups", "databaseToolIds"],
    ] as const) {
      register({
        id,
        name,
        description:
          id === "database"
            ? "Run an approved, scoped, read-only database lookup. No arbitrary SQL."
            : "Use an explicitly approved connection with its existing scope, credential and request limits.",
        schema: z.object({
          target: z.string().max(100),
          arguments: z.record(z.string(), z.unknown()).default({}),
        }),
        permissions: ["agents.write"],
        configuration: [
          "An approved connection selected for this project or request",
        ],
        run: async (input, s) => {
          if (!s.userId)
            throw AppError.forbidden(
              "An authorized integration owner is required.",
            );
          if (s.config && !s.config[key].includes(input.target))
            throw AppError.forbidden(
              "This connection is not enabled for the published project.",
            );
          const service =
            id === "http"
              ? this.ctx.integrations
              : id === "mcp"
                ? this.ctx.mcp
                : this.ctx.databaseTools;
          const data = await service.invoke(
            s.tenantId,
            s.userId,
            input.target,
            input.arguments,
            s.signal,
          );
          return {
            text: `${name} result:\n\n\`\`\`json\n${toJson(data).slice(0, 14000)}\n\`\`\``,
            data,
          };
        },
      });
    }
    register({
      id: "coding",
      name: "Software development",
      description:
        "Inspect imported repositories and use reviewed coding, isolated JavaScript/TypeScript tests and GitHub publication workflows.",
      schema: z.object({
        repositoryId: z.string().max(100).optional(),
        inlineTest: z.string().min(1).max(20000).optional(),
      }),
      configuration: ["An imported repository"],
      run: async (input, s) => {
        if (!s.userId || (s.apiKeyId && !s.projectId))
          throw AppError.forbidden(
            "Repository access needs an authorized project owner and project scope.",
          );
        if (input.inlineTest) {
          if (s.apiKeyId || !s.conversationId || !s.inlineCheck)
            throw AppError.forbidden(
              "Run explicit inline tests from your Studio conversation.",
            );
          const release = await this.ctx.engine.reserveExternal(
            384 * 1024 ** 2,
          );
          try {
            const path = s.inlineTypes ? "inline.test.ts" : "inline.test.js";
            const report = await runSandbox(
              [{ path, content: input.inlineTest }],
              [path],
              s.signal,
              s.inlineTypes,
            );
            return {
              text:
                (s.inlineTypes
                  ? "Isolated TypeScript checks · "
                  : "Isolated JavaScript tests · ") +
                report.tests.filter((x) => x.passed).length +
                "/" +
                report.tests.length +
                " passed · " +
                report.assertions +
                " assertions" +
                (report.error ? "\n" + report.error : "") +
                report.tests
                  .filter((x) => !x.passed)
                  .map((x) => "\n" + x.name + " · " + x.error)
                  .join(""),
              status: report.passed ? "complete" : "needs_review",
              data: report,
            };
          } finally {
            release();
          }
        }
        const repositories = (
          await this.ctx.coding.list(s.tenantId, s.userId)
        ).filter((r) => !s.projectId || r.project_id === s.projectId);
        const id = input.repositoryId ?? repositories[0]?.id;
        if (!id || !repositories.some((r) => r.id === id))
          return {
            text: "Import a repository in this project's Coding Workspace to inspect source and prepare a reviewed change.",
            status: "needs_review",
            nextAction: {
              page: "Coding Workspace",
              label: "Open the coding workflow",
            },
          };
        const result = await this.ctx.coding.files(s.tenantId, s.userId, id);
        return {
          text: result.files
            .map(
              (f) =>
                `- ${f.path}: ${f.bytes} bytes; ${f.diagnostics.length} diagnostic(s)`,
            )
            .join("\n"),
          data: result,
          nextAction: {
            page: "Coding Workspace",
            label: "Review a fix or run isolated tests",
          },
        };
      },
    });
    register({
      id: "automation",
      name: "Automations and reminders",
      description:
        "Inspect scheduled workflows and create or change schedules through an explicit reviewed workflow.",
      schema: objectInput,
      permissions: ["agents.write"],
      approval:
        "Schedule creation, changes and cancellation require explicit review",
      run: async (_input, s) => {
        if (!s.userId || s.apiKeyId)
          throw AppError.forbidden(
            "Schedule management requires an interactive authorized session.",
          );
        const workflows = await this.ctx.automation.workflows(
          s.tenantId,
          s.userId,
        );
        return {
          text: workflows.length
            ? workflows
                .map(
                  (w) =>
                    `- ${w.name}: ${w.enabled ? "scheduled" : "paused or manual"}`,
                )
                .join("\n")
            : "No saved automations yet. Choose a task, its authorized skills and a schedule in Automations.",
          data: workflows,
          nextAction: {
            page: "Automations",
            label: "Create or review a schedule",
          },
        };
      },
    });
    register({
      id: "administration",
      name: "Administrative diagnostics",
      description:
        "Explain installed models and measured runtime availability. Configuration changes remain reviewed operations.",
      schema: objectInput,
      permissions: ["models.manage"],
      run: async (_input, s) => {
        if (s.apiKeyId)
          throw AppError.forbidden(
            "Administrative diagnostics require an interactive administrator session.",
          );
        const models = (await this.ctx.models.list()).map((m) => ({
          name: m.name,
          kind: m.kind,
          enabled: m.enabled,
        }));
        const data = {
          runtimeInstalled: !!this.ctx.engine.runtime.serverPath(),
          models,
        };
        return {
          text: `Inference runtime: ${data.runtimeInstalled ? "installed" : "not installed"}.\n\n${models.map((m) => `- ${m.name}: ${m.kind}, ${m.enabled ? "enabled" : "disabled"}`).join("\n") || "No models installed."}`,
          data,
          nextAction: {
            page: "System Settings",
            label: "Review diagnostics and guided configuration",
          },
        };
      },
    });
    register({
      id: "communication",
      name: "Communication drafts",
      description:
        "Draft messages and professional text using local inference. Sending is not performed.",
      schema: z.object({ request: z.string().min(4).max(6000) }),
      timeoutMs: 120000,
      run: async (input, s) => {
        const p = await this.ctx.chat.prepare({
          tenantId: s.tenantId,
          config: s.config ?? null,
          query: input.request,
          history: [
            {
              role: "user",
              content: `Draft the requested communication. Do not send it or claim that it was sent.\n\n${input.request}`,
            },
          ],
          memoryAccess: s.memoryAccess ?? null,
          signal: s.signal,
          inferenceScope: s,
          maxTokens: 800,
        });
        try {
          const answer = await completeSkill(s, p.lease, p.params);
          return {
            text: answer.content,
            citations: p.citations,
            usage: answer.usage,
            model: p.model.id,
            adapterId: p.adapterId,
          };
        } finally {
          p.lease.release();
        }
      },
    });
    register({
      id: "specialist",
      name: "Specialist collaboration",
      description:
        "Delegate one bounded question to an explicitly selected published specialist. No recursive delegation.",
      schema: z.object({
        target: z.string().max(100),
        question: z.string().min(1).max(4000),
      }),
      permissions: ["agents.read"],
      timeoutMs: 120000,
      configuration: [
        "A published specialist explicitly selected for this project",
      ],
      run: async (input, s) => {
        if (!s.config?.specialistIds.includes(input.target))
          throw AppError.forbidden(
            "This specialist is not enabled for delegation.",
          );
        const agent = await this.ctx.agents.require(s.tenantId, input.target),
          config = await this.ctx.agents.publishedConfig(agent);
        if (!config)
          throw AppError.invalid("The selected specialist is not published.");
        const direct = await this.respond(
          {
            ...s,
            agentId: agent.id,
            config: {
              ...config,
              tools: config.tools.filter((t) => t !== "specialist"),
              specialistIds: [],
            },
            memoryAccess: null,
          },
          input.question,
        );
        if (direct) return direct;
        const p = await this.ctx.chat.prepare({
          tenantId: s.tenantId,
          config,
          query: input.question,
          history: [{ role: "user", content: input.question }],
          memoryAccess: null,
          signal: s.signal,
          inferenceScope: s,
          maxTokens: 800,
        });
        try {
          const answer = await completeSkill(s, p.lease, p.params);
          return {
            text: answer.content,
            citations: p.citations,
            usage: answer.usage,
            model: p.model.id,
            adapterId: p.adapterId,
          };
        } finally {
          p.lease.release();
        }
      },
    });
  }
  register(definition: Definition) {
    if (this.definitions.has(definition.id))
      throw new Error(`Duplicate skill: ${definition.id}`);
    this.definitions.set(definition.id, definition);
  }
  private privateConversation(s: SkillScope) {
    if (!s.userId || !s.conversationId || s.apiKeyId)
      throw AppError.forbidden(
        "This skill requires the current user's conversation attachments.",
      );
  }
  async preferences(tenantId: string, userId?: string | null) {
    const row = userId
      ? await this.ctx.db.get<{ configuration: string }>(
          "SELECT configuration FROM skill_settings WHERE tenant_id=? AND user_id=?",
          [tenantId, userId],
        )
      : undefined;
    return preferencesSchema.parse(
      fromJson(row?.configuration, {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        researchEnabled: false,
      }),
    );
  }
  async savePreferences(tenantId: string, userId: string, input: unknown) {
    const p = preferencesSchema.parse(input);
    p.timeZone = validTimeZone(p.timeZone);
    await this.ctx.db.run(
      "INSERT INTO skill_settings(tenant_id,user_id,configuration,updated_at) VALUES(?,?,?,?) ON CONFLICT(tenant_id,user_id) DO UPDATE SET configuration=excluded.configuration,updated_at=excluded.updated_at",
      [tenantId, userId, toJson(p), nowIso()],
    );
    return p;
  }
  async provider() {
    return providerSchema.parse(
      await this.ctx.settings.get("skills.research.provider", {}),
    );
  }
  async configureProvider(input: unknown) {
    const config = providerSchema.parse(input);
    if (config.url && !config.managed) providerUrl(config);
    else if (config.enabled && !config.managed)
      throw AppError.invalid(
        "Enter the SearXNG endpoint before enabling research.",
      );
    await this.ctx.settings.set("skills.research.provider", config);
    return config;
  }
  private async principal(s: SkillScope) {
    if (!s.userId) return null;
    return this.ctx.db.get<{
      platform_role: PlatformRole | null;
      role: TenantRole | null;
    }>(
      "SELECT u.platform_role,m.role FROM users u JOIN tenants t ON t.id=? AND t.status='active' LEFT JOIN memberships m ON m.user_id=u.id AND m.tenant_id=t.id WHERE u.id=? AND u.status='active'",
      [s.tenantId, s.userId],
    );
  }
  async catalog(tenantId: string, userId: string) {
    const p = await this.principal({
        tenantId,
        userId,
        signal: AbortSignal.timeout(5000),
      }),
      provider = await this.provider();
    const catalog = [...this.definitions.values()].map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      inputSchema: z.toJSONSchema(d.schema),
      outputSchema: {
        type: "object",
        required: ["text"],
        properties: {
          text: { type: "string" },
          data: {},
          citations: { type: "array" },
          files: { type: "array" },
          status: { enum: ["complete", "needs_review"] },
        },
      },
      permissions: d.permissions,
      configurationRequirements: d.configuration,
      availability:
        !p ||
        d.permissions.some(
          (permission) => !can(p.platform_role, p.role, permission),
        )
          ? "not_authorized"
          : d.id === "research" && !provider.enabled
            ? "needs_setup"
            : d.id === "science" &&
                !this.ctx.studioRuntimes.describe("science").ready
              ? "needs_setup"
              : ["ocr", "vision", "transcribe", "speak"].includes(d.id) &&
                  !this.ctx.studioRuntimes.describe(
                    d.id === "transcribe" || d.id === "speak"
                      ? "speech"
                      : (d.id as "ocr" | "vision"),
                  ).ready
                ? "needs_setup"
                : "available",
      executionLimits: {
        timeoutMs: d.timeoutMs,
        concurrentPerOwner: 2,
        requestsPerMinute: 30,
      },
      approval: d.approval,
    }));
    return catalog;
  }
  async runtime(
    tenantId: string,
    userId?: string | null,
    config?: AgentConfig | null,
  ) {
    const settings = await this.preferences(
      tenantId,
      userId ?? config?.skillOwnerId,
    );
    const p = await this.principal({
      tenantId,
      userId: userId ?? config?.skillOwnerId,
      signal: AbortSignal.timeout(5000),
    });
    const researchEnabled =
      (config
        ? config.boundaries?.allowExternalResearch === true
        : settings.researchEnabled) && (await this.provider()).enabled;
    const skills = (config ? config.tools : CORE).filter((id) => {
      const d = this.definitions.get(id);
      if (!d || (id === "research" && !researchEnabled)) return false;
      return (
        ["time", "calculate"].includes(id) ||
        (!!p &&
          d.permissions.every((permission) =>
            can(p.platform_role, p.role, permission),
          ))
      );
    });
    return {
      clock: clockContext(settings.timeZone),
      skills,
      researchEnabled,
      companion: !config && userId ? settings.companion : undefined,
    };
  }
  async execute(id: string, raw: unknown, s: SkillScope): Promise<SkillResult> {
    if (s.blockedAutomatic?.includes(id))
      return {
        skill: "routing_review",
        status: "needs_review",
        text: "This automatic skill is disabled in Routing. Select the skill explicitly or adjust your preferences.",
      };
    meter(s);
    const d = this.definitions.get(id);
    if (!d) throw AppError.invalid("That skill is unavailable.");
    if (
      s.config?.boundaries?.semanticValidation &&
      !this.authorizedScopes.has(s)
    ) {
      const decision = await this.semantic.classify(
        s,
        "Execute the proposed skill request.",
        { skill: id, input: raw },
      );
      if (decision.decision !== "allow")
        return this.semantic.refusal(s, decision);
    }
    if (s.config && !s.config.tools.includes(id))
      throw AppError.forbidden(
        "This skill is not enabled in the project's configuration.",
      );
    const p = await this.principal(s);
    // API callers may use only published, explicitly enabled skills. Private resources remain owned by the configured author.
    if (
      s.apiKeyId &&
      !s.config &&
      !["time", "calculate", "export"].includes(id)
    )
      throw AppError.forbidden(
        "Use a published specialist with explicitly enabled skills for this API capability.",
      );
    const apiCore =
      s.apiKeyId &&
      [
        "time",
        "calculate",
        "export",
        ...(s.config ? ["knowledge"] : []),
      ].includes(id);
    if (
      !apiCore &&
      (!p ||
        d.permissions.some(
          (permission) => !can(p.platform_role, p.role, permission),
        ))
    )
      throw AppError.forbidden("You do not have permission to use this skill.");
    s.checks?.spend(id);
    const input = d.schema.parse(raw),
      owner = `${s.tenantId}:${s.apiKeyId ?? s.userId}`;
    if (Buffer.byteLength(toJson(input)) > 600000)
      throw AppError.invalid("Skill input exceeds the safe size limit.");
    const wait = this.ctx.rateLimiter.take(`skills:${owner}`, 30);
    if (wait > 0)
      throw new AppError("rate_limited", "Skill request limit reached.", {
        retryAfterSeconds: wait,
      });
    if (
      (this.active.get(owner) ?? 0) >= 2 ||
      [...this.active.values()].reduce((a, b) => a + b, 0) >= 8
    )
      throw AppError.unavailable(
        "The skill execution limit is reached. Wait for an active task to finish.",
      );
    this.active.set(owner, (this.active.get(owner) ?? 0) + 1);
    const runId = newId("skl"),
      signal = AbortSignal.any([s.signal, AbortSignal.timeout(d.timeoutMs)]);
    try {
      await this.ctx.db.run(
        "INSERT INTO skill_runs(id,tenant_id,user_id,agent_id,skill_id,status,created_at) VALUES(?,?,?,?,?,'running',?)",
        [
          runId,
          s.tenantId,
          s.apiKeyId ? null : (s.userId ?? null),
          s.agentId ?? null,
          id,
          nowIso(),
        ],
      );
      signal.throwIfAborted();
      const result = await d.run(input, { ...s, signal });
      signal.throwIfAborted();
      await this.ctx.db.run(
        "UPDATE skill_runs SET status=?,summary=?,completed_at=? WHERE id=?",
        [
          result.status ?? "complete",
          `${d.name} completed${result.files?.length ? `; ${result.files.length} file(s)` : ""}.`,
          nowIso(),
          runId,
        ],
      );
      await this.ctx.audit.record({
        tenantId: s.tenantId,
        actor: {
          type: s.apiKeyId ? "api_key" : "user",
          id: s.apiKeyId ?? s.userId ?? "system",
        },
        action: "skill.execute",
        target: { type: "skill_run", id: runId },
        details: { skill: id, status: result.status ?? "complete" },
      });
      return { ...result, usage: skillUsage(s), skill: id, runId };
    } catch (error) {
      await this.ctx.db.run(
        "UPDATE skill_runs SET status='failed',error=?,completed_at=? WHERE id=?",
        [
          error instanceof AppError
            ? error.message.slice(0, 500)
            : "The skill did not complete.",
          nowIso(),
          runId,
        ],
      );
      throw error;
    } finally {
      const n = (this.active.get(owner) ?? 1) - 1;
      if (n) this.active.set(owner, n);
      else this.active.delete(owner);
    }
  }
  async respond(
    s: SkillScope,
    query: string,
    manual?: z.infer<typeof invocationSchema>,
  ): Promise<SkillResult | null> {
    meter(s);
    // The mic contains audio, not a text question. Apply project scope when
    // the transcript enters chat. Skill and user checks still run in execute.
    if (
      s.voiceTurn?.recording &&
      manual?.id === "transcribe" &&
      !manual.input.summarize
    ) {
      this.authorizedScopes.add(s);
      return this.execute("transcribe", manual.input, s);
    }
    const refusal = boundaryRefusal(s.config?.boundaries, query);
    if (refusal) return { text: refusal, skill: "project_boundaries" };
    if (!manual) {
      const topic = s.config?.knowledgeBaseIds.length && divisionOpener(query);
      if (topic)
        return {
          skill: "clarification",
          text: "What would you like to know about " + topic + "?",
        };
      const overview = await this.semantic.projectOverview(s, query);
      if (overview) return overview;
    }
    // Transcription prepares an owned input; it does not answer or summarize it.
    // A subsequent voice question still passes the ordinary semantic policy.
    if (manual?.id === "transcribe" && !manual.input.summarize) {
      this.authorizedScopes.add(s);
      return this.execute("transcribe", manual.input, s);
    }
    if (s.config?.memory === "agent" && extractRememberRequest(query))
      return {
        text: "Shared project memory changes require review. Open this project's Memory page, verify the information and save it there. Nothing has been added yet.",
        skill: "memory",
        status: "needs_review",
        nextAction: {
          page: s.projectId ? `Project:${s.projectId}:Memory` : "Memory",
          label: "Review shared memory",
        },
      };
    if (!s.policyHistory && s.userId && s.conversationId) {
      await this.ctx.chat.conversation(s.tenantId, s.userId, s.conversationId);
      s = {
        ...s,
        policyHistory: (
          await this.ctx.chat.messages(s.tenantId, s.conversationId)
        ).slice(-6),
      };
    }
    const decision = await this.semantic.classify(
      s,
      query,
      manual ? { skill: manual.id, input: manual.input } : undefined,
    );
    if (decision.decision !== "allow")
      return this.semantic.refusal(s, decision);
    this.authorizedScopes.add(s);
    if (manual) {
      // A manual argument cannot smuggle a forbidden request past the visible question.
      const blocked = boundaryRefusal(
        s.config?.boundaries,
        [query, toJson(manual.input)].join(" "),
      );
      if (blocked) return { text: blocked, skill: "project_boundaries" };
      return this.execute(manual.id, manual.input, s);
    }
    if (s.manualOnly && s.config?.boundaries?.mode !== "strict") return null;
    const desktop = desktopIntent(query);
    if (desktop && s.userId && s.conversationId && !s.apiKeyId) {
      const browser = !s.config || s.config.tools.includes("browser_read");
      const apps = !s.config || s.config.tools.includes("desktop_apps");
      if (desktop.kind === "capabilities") {
        const live =
          (s.allowResearch ??
            (s.config
              ? s.config.boundaries?.allowExternalResearch === true
              : (await this.preferences(s.tenantId, s.userId))
                  .researchEnabled)) &&
          (!s.config || s.config.tools.includes("research")) &&
          (await this.provider()).enabled;
        return {
          skill: "capabilities",
          text: [
            live
              ? "I can search the web, read public pages and cite sources here. Try “Search the web for recent NASA news.”"
              : "Web research is off here. To search and cite sources, enable SearXNG and allow web research in " +
                (s.config ? "this project." : "Skills & Integrations."),
            browser || apps
              ? "With a connected VS Code project, I can propose steps for your approval. " +
                (apps
                  ? "Windows apps can launch Calculator, Notepad, Paint or File Explorer. "
                  : "") +
                (browser
                  ? "Browser routines can open a public page, follow a named link and read text in Edge. "
                  : "") +
                "Try “" +
                (browser
                  ? "Open https://example.org and read the page"
                  : "Open Calculator") +
                "”. Choose Run and save to repeat it later."
              : "Desktop actions are disabled in this project.",
            "I can’t take unrestricted control of your PC, sign in to websites or submit forms.",
          ].join("\n\n"),
          ...(!live && !s.config
            ? {
                nextAction: {
                  page: "Skills & Integrations",
                  label: "Set up web research",
                },
              }
            : {}),
        };
      }
      if (desktop.kind === "unsupported")
        return {
          skill: "desktop_help",
          text: "I can open a public HTTPS page without credentials or a query, follow named links and read text. I haven’t run anything. Keep private information and account actions out of browser routines.",
        };
      if (
        (desktop.browser && !browser) ||
        (desktop.apps && !apps) ||
        (!browser && !apps)
      )
        return {
          skill: "desktop_help",
          text: "This project doesn’t allow that desktop action. Enable the required Windows apps or Browser routines skill, save and publish the project.",
        };
      const slug = s.agentId
        ? (await this.ctx.agents.require(s.tenantId, s.agentId)).slug
        : undefined;
      return {
        skill: "desktop_review",
        desktop: { task: desktop.task, slug },
        text:
          "Review this task in Nexus Companion on your PC. " +
          (desktop.saved
            ? "Select Run to replay the saved steps."
            : "Choose Run once or Run and save to name this automation.") +
          " Nothing has run yet.",
      };
    }
    if (s.userId && s.conversationId && !s.apiKeyId) {
      const files = await this.ctx.attachments.list(
        s.tenantId,
        s.userId,
        s.conversationId,
      );
      const audio = files.findLast((f) => /\.wav$/i.test(f.filename)),
        image = files.findLast((f) => /\.(png|jpe?g|webp)$/i.test(f.filename)),
        pdf = files.findLast((f) => /\.pdf$/i.test(f.filename));
      const wantsRead =
        /\b(ocr|extract|read (?:the |this )?(?:text|scan)|scanned|scan)\b|(?:استخرج|اقرأ)/i.test(
          query,
        );
      const selected =
        audio &&
        /\b(transcribe|audio|recording|summarize|summarise)\b/i.test(query)
          ? { id: "transcribe", file: audio }
          : wantsRead && (image || pdf)
            ? {
                id: "ocr",
                file: /\b(pdf|scanned|document)\b/i.test(query)
                  ? (pdf ?? image)
                  : files.at(-1)?.id === pdf?.id
                    ? pdf
                    : (image ?? pdf),
              }
            : image &&
                (files.at(-1)?.id === image.id ||
                  /\b(image|picture|photo)\b/i.test(query)) &&
                /\b(analy[sz]e|describe|image|picture|photo|what|see|look)\b|(?:الصورة|حلل|صف)/i.test(
                  query,
                )
              ? { id: "vision", file: image }
              : null;
      if (selected && (!s.config || s.config.tools.includes(selected.id)))
        return this.execute(
          selected.id,
          {
            attachmentId: selected.file!.id,
            question: query,
            summarize: /\bsummari[sz]e\b/i.test(query),
          },
          s,
        );
    }
    if (
      s.conversationId &&
      s.userId &&
      !s.apiKeyId &&
      (!s.config || s.config.tools.includes("export")) &&
      /\b(?:export|download|save|create|make|generate)\b/i.test(query)
    ) {
      const format = query
        .match(/\b(pdf|docx|word|pptx|powerpoint|markdown|text file)\b/i)?.[1]
        ?.toLowerCase();
      if (format) {
        await this.ctx.chat.conversation(
          s.tenantId,
          s.userId,
          s.conversationId,
        );
        const previous = (
          await this.ctx.chat.messages(s.tenantId, s.conversationId)
        )
          .filter((m) => m.role === "assistant" && m.content.trim())
          .at(-1);
        if (previous)
          return this.execute(
            "export",
            {
              format:
                (
                  {
                    word: "docx",
                    powerpoint: "pptx",
                    markdown: "md",
                    "text file": "txt",
                  } as Record<string, string>
                )[format] ?? format,
              title: "Nexus report",
              text: previous.content,
            },
            s,
          );
        return {
          text: "First write or analyze the content to export, or open Skills and file creation to supply the report text.",
          skill: "export",
          status: "needs_review",
        };
      }
    }
    const local = localIntent(query);
    if (local && (!s.config || s.config.tools.includes(local.id)))
      return this.execute(local.id, local.input, s);
    if (
      /\b(remind me|schedule (?:a |an |this )?(?:task|reminder|workflow)|set (?:a |an )?reminder)\b/i.test(
        query,
      )
    )
      return {
        text: "I have not scheduled this yet. Open Automations to review the reminder time or the task's authorized skills, then save it. Reminders appear in Studio when due; they do not send email or desktop notifications.",
        skill: "automation",
        status: "needs_review",
        nextAction: {
          page: "Automations",
          label: "Review a reminder or scheduled task",
        },
      };
    if (legacyResearchIntent(query)) {
      const preferences = await this.preferences(s.tenantId, s.userId);
      const allowed =
        s.allowResearch ??
        (s.config
          ? s.config.boundaries?.allowExternalResearch === true
          : preferences.researchEnabled);
      if (
        !allowed ||
        (s.config && !s.config.tools.includes("research")) ||
        !(await this.provider()).enabled
      )
        return {
          text: "I do not have authorized live research for this request. Open Skills & Integrations to connect SearXNG, then enable web research for this conversation or project. I cannot verify current external facts from model memory.",
          skill: "research_unavailable",
          nextAction: {
            page: "Skills & Integrations",
            label: "Configure web research",
          },
        };
      const urls = query.match(/https:\/\/[^\s<>"']+/g)?.slice(0, 4);
      return this.execute(
        "research",
        urls?.length
          ? { operation: urls.length > 1 ? "compare" : "open", urls }
          : {
              readPages: true,
              query:
                webQuery(query)?.query ??
                query
                  .replace(
                    /^.*?\b(?:search (?:the )?(?:web|internet)|web search)\s*(?:for)?[:\s]*/i,
                    "",
                  )
                  .slice(0, 1000),
            },
        { ...s, allowResearch: true },
      );
    }
    if (
      s.conversationId &&
      s.userId &&
      !s.apiKeyId &&
      (!s.config || s.config.tools.includes("data")) &&
      (requestsR(query) ||
        /\b(analy[sz]e|analysis|statistics|data quality|chart|spreadsheet|average|totals?|regression|forecast|hypothesis|t-test|machine learning|clean|transform|predict|correlation|python)\b/i.test(
          query,
        ))
    ) {
      const files = await this.ctx.attachments.list(
        s.tenantId,
        s.userId,
        s.conversationId,
      );
      if (files.some((f) => /\.(csv|tsv|xlsx)$/i.test(f.filename))) {
        if (
          (!s.config || s.config.tools.includes("science")) &&
          (requestsR(query) ||
            /\b(python|regression|forecast|hypothesis|t-test|machine learning|clean|transform|predict|correlation)\b/i.test(
              query,
            ))
        )
          return this.execute(
            "science",
            {
              question: query,
              language: requestsR(query) ? "r" : "python",
            },
            s,
          );
        return this.execute("data", {}, s);
      }
    }
    const sourceIds = s.config?.knowledgeBaseIds ?? s.kbIds ?? [];
    const searchText = sourceQuery(query, s.policyHistory);
    let namedSource: NamedSource | null = null;
    if (sourceIds.length) {
      try {
        const source = await this.ctx.knowledge.readNamedSource(
          s.tenantId,
          sourceIds,
          searchText,
          s.signal,
        );
        if (source && searchText !== query) source.referenceOnly = false;
        namedSource = source;
        if (
          source &&
          !(
            s.config?.boundaries?.mode === "strict" &&
            !s.config.boundaries.semanticValidation
          )
        ) {
          // Source accuracy is independent of the user's strict/hybrid/general topic setting.
          const sourceScope: SkillScope = {
            ...s,
            config: s.config
              ? {
                  ...s.config,
                  boundaries:
                    s.config.boundaries ??
                    boundariesSchema.parse({
                      mode: "general",
                      escalationInstructions: "",
                    }),
                }
              : agentConfigSchema.parse({
                  instructions:
                    "Explain the user's supplied documents using their current contents.",
                  modelId: s.modelId ?? null,
                  knowledgeBaseIds: sourceIds,
                  boundaries: { mode: "general", escalationInstructions: "" },
                }),
          };
          return this.semantic.answer(sourceScope, query, decision, source);
        }
      } catch (error) {
        s.signal.throwIfAborted();
        if (error instanceof AppError && error.code === "forbidden")
          throw error;
        return {
          text:
            error instanceof AppError &&
            ["conflict", "unavailable"].includes(error.code)
              ? error.message
              : "I could not retrieve the saved text for that document. Check its indexing status under Knowledge.",
          skill: "document_source",
          status: "needs_review",
        };
      }
    }
    if (
      s.config?.boundaries?.semanticValidation &&
      sourceIds.length &&
      divisions(searchText).length &&
      !namedSource
    )
      return this.semantic.answer(s, query, decision);
    if (s.config?.boundaries?.mode === "strict") {
      if (s.config.boundaries.semanticValidation)
        return this.semantic.answer(s, query, decision);
      const policy = s.config.boundaries;
      const hits =
        namedSource?.hits ??
        (
          await this.ctx.knowledge.search(
            s.tenantId,
            s.config.knowledgeBaseIds,
            searchText,
            5,
            s.signal,
          )
        ).filter((h) => h.lexicalRank !== null);
      if (!hits.length)
        return {
          text: [
            policy.missingInformationResponse,
            policy.escalationInstructions,
          ]
            .filter(Boolean)
            .join("\n\n"),
          skill: "project_sources",
        };
      return {
        text: `Approved source excerpts (no additional policy claims):\n\n${hits
          .map(
            (h, i) =>
              `[${i + 1}] **${h.title.replace(/[\[\]<>]/g, "")} — version ${h.version}**\n\n${h.text
                .split("\n")
                .map((line) => `> ${line}`)
                .join("\n")}`,
          )
          .join("\n\n")}\n\n${policy.escalationInstructions}`,
        citations: hits.map((h, i) => ({
          index: i + 1,
          documentId: h.documentId,
          title: h.title,
          section: h.heading,
          version: h.version,
          excerpt: h.text.slice(0, 280),
        })),
        skill: "project_sources",
      };
    }
    return null;
  }
  async authorize(s: SkillScope, query: string) {
    const decision = await this.semantic.classify(s, query);
    return decision.decision === "allow"
      ? null
      : this.semantic.refusal(s, decision).text;
  }
}
