import { declinesWeb, webQuery } from "../../../../vscode/research.cjs";
import { Controller } from "../reasoning/controller";
import { reconcile } from "./reconcile";
import { boundaryRefusal } from "../agents/boundaries";
import type { AgentConfig } from "../agents";
import {
  complete,
  streamCompletion,
  type ChatMessage,
  type StreamEvent,
  type CompletionParams,
} from "../chat/inference";
import type { PrepareInput, Prepared } from "../chat";
import { AppError, newId, nowIso } from "../shared";
import { dot } from "../knowledge/embedder";
import { estimateTokens, profile, resolveEffort } from "../reasoning";
import type { SkillResult, SkillScope } from "../skills";
import type { SearchHit } from "../knowledge";
import {
  classify,
  intents,
  arithmetic,
  type Task,
  type Intent,
} from "./classify";
import { schema, rank, version, type Candidate, type Policy } from "./policy";
import { profiles, type Services } from "./profiles";
import {
  inlineTest,
  allowed,
  chain,
  planTools,
  requestsR,
  review,
  type Invocation,
} from "./tools";
import { verifiedIdentity } from "../models/identity";
type Request = {
  tenantId: string;
  userId: string;
  api?: boolean;
  conversationId?: string;
  agentId?: string | null;
  config?: AgentConfig | null;
  query: string;
  history: { role: string; content: string }[];
  mode?: Policy["mode"];
  strategy?: Policy["strategy"];
  signal: AbortSignal;
  pin?: string | null;
  selection?: boolean;
};
export async function policy(ctx: Services, t: string, u: string) {
  const row = await ctx.db.get<{ revision: string; policy: string }>(
    "SELECT revision,policy FROM routing_policies WHERE tenant_id=? AND user_id=? ORDER BY revision DESC LIMIT 1",
    [t, u],
  );
  return {
    revision: String(row?.revision ?? 0),
    settings: schema.parse(row ? JSON.parse(row.policy) : {}),
  };
}
export class Orchestrator {
  evolution?: import("../evolution").Evolution;
  constructor(readonly ctx: Services) {}
  async open(r: Request) {
    if ((r.config && !r.config.adaptiveModels?.length) || (r.api && !r.config))
      return;
    const { revision, settings: p } = await policy(
      this.ctx,
      r.tenantId,
      r.userId,
    );
    if (!p.enabled) return;
    if (r.mode) p.mode = r.mode;
    if (r.strategy) p.strategy = r.strategy;
    if (p.advanced && p.mode !== "manual" && !r.selection)
      r = {
        ...r,
        signal: AbortSignal.any([r.signal, AbortSignal.timeout(p.maxTimeMs)]),
      };
    if (
      r.config &&
      r.pin &&
      !r.config.adaptiveModels?.includes(r.pin) &&
      r.pin !== r.config.modelId
    )
      throw AppError.forbidden("Select a model enabled for this project.");
    const prior = r.history
      .slice(0, -1)
      .filter((m) => m.role === "user")
      .slice(-8)
      .map((m) => m.content);
    const tokens = prior.reduce((n, m) => n + estimateTokens(m), 0);
    const task = classify(r.query, prior, tokens);
    const route = new Route(this.ctx, r, p, revision, task);
    route.evolution = this.evolution;
    if (
      !r.config &&
      !r.pin &&
      p.mode !== "manual" &&
      task.ambiguous &&
      r.query.length >= 24
    ) {
      try {
        const hint = await route.assist();
        if (hint) Object.assign(task, classify(r.query, prior, tokens, hint));
      } catch {
        r.signal.throwIfAborted();
        route.fallbacks.push("Classifier unavailable. Used local rules.");
      }
    }
    if (!r.selection) {
      const files = r.conversationId
        ? await this.ctx.attachments.list(
            r.tenantId,
            r.userId,
            r.conversationId,
          )
        : [];
      route.attachments = files.map((f) => f.filename);
      route.required = planTools(task, r.query, route.attachments);
      if (p.advanced && p.mode !== "manual") {
        route.reasoning = new Controller(
          this.ctx,
          r.query,
          task,
          p,
          route.attachments,
          route.required,
          r.history,
          r.signal,
        );
        if (route.classifierBudget)
          route.reasoning.reserve(route.classifierBudget);
      }
    }
    return route;
  }
}

export function validate(text: string, format: unknown) {
  if (!text.trim()) return false;
  if (!format) return true;
  const f = format as {
    type?: string;
    json_schema?: { schema?: { required?: unknown; type?: string } };
  };
  if (!f.type?.startsWith("json")) return true;
  try {
    const data = JSON.parse(text),
      schema = f.json_schema?.schema;
    if (schema?.type === "array") return Array.isArray(data);
    if (schema?.type && schema.type !== "object")
      return typeof data === schema.type;
    return (
      !!data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      (!Array.isArray(schema?.required) ||
        schema.required.every((k) => Object.hasOwn(data, k)))
    );
  } catch {
    return false;
  }
}
export class Route {
  evolution?: import("../evolution").Evolution;
  ticket?: import("../evolution/recovery").Ticket;
  reasoning?: Controller;
  private assistantBudget = 0;
  readonly started = Date.now();
  readonly id = newId("route");
  tools: string[] = [];
  stages: { stage: string; model?: string; count?: number }[] = [];
  required: string[] = [];
  attachments: string[] = [];
  fallbacks: string[] = [];
  candidates: Candidate[] = [];
  context: Record<string, number> = {};
  verification = "unverified";
  sources = 0;
  reason = "Used the existing authorized workflow.";
  selected: Candidate | undefined;
  private saved = false;
  private attempts = 0;
  private candidateIndex = 0;
  private prepareAgain?: () => Promise<Prepared>;
  private partial?: SkillResult;
  private checked = new Set<string>();
  private kbCount = 0;
  private routingMs = 0;
  private phase = "selection";
  private timing:
    | {
        loadMs: number | null;
        ttftMs?: number;
        tokensPerSecond?: number;
        context: number;
        memoryBytes?: number;
      }
    | undefined;
  private failure: string | null = null;
  private sourceKinds: string[] = [];
  private requiredKnowledge: string[] = [];
  partialCitations() {
    return this.partial?.citations ?? [];
  }
  setSources(hits: SearchHit[], memory: string[]) {
    const memoryCount = memory.length;
    this.reasoning?.sources(
      hits.map((h) => h.text),
      memory,
    );
    this.sourceKinds = [
      ...new Set([
        ...hits.map((h) =>
          h.kbId === "attachment" ? "attachment" : "knowledge",
        ),
        ...(memoryCount ? ["memory"] : []),
      ]),
    ];
    if (this.partial) for (const h of hits) this.collect(h.text);
  }
  partialAnswer(error: unknown) {
    if (
      !this.partial ||
      this.r.signal.aborted ||
      (error instanceof AppError &&
        error.status < 500 &&
        !/context/i.test(error.message))
    )
      return;
    this.verification = "partial";
    this.fallbacks.push("Returned computed table only");
    return (
      this.partial.text +
      "\n\nOnly the table was processed. Document comparison could not be verified."
    );
  }
  constructor(
    private ctx: Services,
    readonly r: Request,
    readonly p: Policy,
    readonly revision: string,
    readonly task: Task,
  ) {}
  get classifierBudget() {
    return this.assistantBudget;
  }
  async assist(): Promise<Intent | undefined> {
    const { engine, models, embedder } = this.ctx;
    const idle = engine.pool
      .status(true)
      .filter(
        (w) =>
          w.state === "ready" &&
          !w.queued &&
          !w.inflight &&
          w.workerModelId === w.modelId,
      );
    const signal = AbortSignal.any([this.r.signal, AbortSignal.timeout(8000)]);
    const query = this.r.query.slice(0, 750);
    if (this.p.semantic && idle.some((w) => w.kind === "embedding")) {
      const embed = await embedder.model();
      if (embed && idle.some((w) => w.modelId === embed.id)) {
        const examples: Partial<Record<Intent, string>> = {
          coding: "software implementation and source code",
          logic: "reasoning with facts and deductions",
          math: "numerical calculations and equations",
          education: "tutorial and learning assistance",
          writing: "imaginative narrative and poetry",
          analysis: "interpret trends in data",
          communication: "compose professional correspondence",
        };
        const ref = await embedder.embed(
            Object.values(examples),
            "document",
            signal,
          ),
          q = await embedder.embed([query], "query", signal);
        if (ref && q && ref.modelId === q.modelId) {
          this.stages.push({
            stage: "semantic similarity",
            model: ref.modelId,
          });
          const scores = ref.vectors
            .map((v, i) => ({ i, s: dot(v, q.vectors[0]!) }))
            .sort((a, b) => b.s - a.s);
          if (scores[0]!.s > 0.55 && scores[0]!.s - scores[1]!.s > 0.06)
            return Object.keys(examples)[scores[0]!.i] as Intent;
        }
      }
    }
    if (!this.p.assist) return;
    const m = (await models.list())
      .filter(
        (m) =>
          m.enabled &&
          m.kind === "chat" &&
          idle.some(
            (w) =>
              w.modelId === m.id &&
              (!this.p.memoryMB ||
                w.estimateBytes <= this.p.memoryMB * 1048576),
          ),
      )
      .sort((a, b) => a.fileSize - b.fileSize)[0];
    if (!m) return;
    const lease = await engine.pool.acquire(models.workerModel(m), { signal });
    try {
      this.assistantBudget = 24;
      const out = await complete(
        lease,
        {
          messages: [
            {
              role: "system",
              content:
                "Classify the following request. Return one JSON object with key intent from " +
                intents.join(", "),
            },
            { role: "user", content: query },
          ],
          responseFormat: { type: "json_object" },
          maxTokens: 24,
          temperature: 0,
          enableThinking: false,
        },
        signal,
      );
      this.stages.push({ stage: "local classification", model: m.id });
      const value = JSON.parse(out.content)?.intent;
      return intents.includes(value) ? value : undefined;
    } finally {
      lease.release();
    }
  }
  async direct(
    scope: SkillScope,
    manual: Invocation | undefined,
    invoke: (
      scope: SkillScope,
      q: string,
      arg?: Invocation,
    ) => Promise<SkillResult | null>,
  ): Promise<SkillResult | null> {
    const { query, config, signal } = this.r;
    this.phase = "skill";
    this.reasoning?.bind(scope);
    this.kbCount = (config?.knowledgeBaseIds ?? scope.kbIds)?.length ?? 0;
    this.requiredKnowledge = this.required.filter((k) =>
      ["knowledge", "documents", "memory", "research", "data"].includes(k),
    );
    if (boundaryRefusal(config?.boundaries, query))
      return invoke(scope, query, manual);
    if (manual) {
      this.required = [manual.id];
      return invoke(scope, query, manual);
    }
    scope.blockedAutomatic = this.p.blocked;
    const first = this.required[0];
    if (
      /\b(?:private|confidential|secret|my code|my file|my data|my notes|api key)\b|\x60{3}/i.test(
        query,
      )
    )
      scope.allowResearch = false;
    if (
      (first === "research" || this.task.follow) &&
      this.task.explicit.some((i) =>
        ["memory", "knowledge", "document", "file", "spreadsheet"].includes(i),
      )
    )
      scope.allowResearch = false;
    if (
      !this.task.explicit.includes("current") &&
      this.task.explicit.includes("forecast") &&
      !this.task.explicit.includes("research")
    )
      scope.allowResearch = false;
    if (
      this.p.blocked.some((id) =>
        ["desktop_apps", "browser_read"].includes(id),
      ) &&
      this.task.explicit.some((x) => ["desktop", "browser"].includes(x))
    )
      return review(
        "Review your desktop and browser permissions before starting this action.",
      );
    const noWeb = declinesWeb(query);
    if (noWeb || this.p.blocked.includes("research"))
      scope.allowResearch = false;
    if (this.p.mode === "manual") scope.manualOnly = true;
    if (scope.manualOnly || config?.boundaries?.mode === "strict")
      return invoke(scope, query);
    if (first && this.p.blocked.includes(first))
      return review(
        "Automatic " +
          first +
          " is off. Select it explicitly or change Routing settings.",
      );
    const enabled = (id: string) => allowed(id, this.p.blocked, config?.tools);
    const call = (arg: Invocation) => invoke(scope, query, arg);
    try {
      const checked = await this.reasoning?.solve(call, enabled);
      if (checked) return checked;
      if (first === "coding") {
        if (scope.apiKeyId || !scope.conversationId || !enabled(first))
          return review(
            "Use Studio with the coding skill enabled to run isolated tests.",
          );
        scope.inlineCheck = true;
        return await call({
          id: first,
          input: { inlineTest: inlineTest(query) },
        });
      }
      if (first === "calculate" && enabled(first)) {
        const local = arithmetic(query);
        if (local) return await call(local);
        if (!config?.boundaries?.responseFormat) {
          const result = await chain(query, call);
          if (result) {
            const count = (result.data as { steps?: unknown[] })?.steps?.length;
            if (count)
              this.stages.push({ stage: "linked calculations", count });
            return result;
          }
        }
      }
      if (
        this.task.explicit.includes("forecast") &&
        !first &&
        this.task.explicit.includes("spreadsheet")
      )
        return review("Attach an Excel or CSV file to run a local forecast.");
      if (
        !first &&
        this.task.explicit.includes("forecast") &&
        !this.task.explicit.includes("current")
      ) {
        scope.manualOnly = true;
        return invoke(scope, query);
      }
      if (first === "science" || first === "data") {
        if (!enabled(first))
          return review(
            "Enable " +
              first +
              " in this project to process the attached table.",
          );
        if (first === "science")
          return await call({
            id: first,
            input: {
              question: query,
              language: requestsR(query) ? "r" : "python",
            },
          });
        const result = await call({
          id: "data",
          input: { chart: this.required.length === 1 },
        });
        if (
          !result?.runId ||
          result.status === "needs_review" ||
          this.required.length === 1
        )
          return result;
        if (
          !enabled("documents") ||
          (config?.boundaries && config.boundaries.mode !== "general")
        )
          return {
            ...result,
            status: "needs_review",
            text:
              result.text +
              "\n\nOnly the table was processed. Enable document analysis and review project scope for comparison.",
          };
        const docs = await call({ id: "documents", input: { query } });
        if (!docs?.runId) return docs;
        this.tools.push("documents");
        this.stages.push({
          stage: "document retrieval",
          count: docs.citations?.length,
        });
        if (
          !docs.citations?.some(
            (c) => c.documentId !== result.citations?.[0]?.documentId,
          )
        )
          return {
            ...result,
            status: "needs_review",
            text:
              result.text +
              "\n\nAttach a readable comparison document to finish.",
          };
        const match = await reconcile(this.ctx, scope, result, docs, query);
        if (match) {
          this.stages.push({
            stage: "rate extraction and comparison",
            count: match.count,
          });
          this.verification = "matched amounts";
          return { ...result, text: match.text, citations: match.citations };
        }
        this.partial = result;
        this.tools.push("data");
        this.stages.push({ stage: "computed table statistics", count: 1 });
        return null;
      }
      if (first === "database") {
        if (scope.apiKeyId && !config?.databaseToolIds.length)
          return review("Select a published database lookup first.");
        const match = query
          .trim()
          .match(/^(?:database )?lookup\s+"([^"]+)"(?:\s+(\{.*\}))?$/i);
        if (!match || !enabled(first) || !scope.userId)
          return review(
            'Choose an enabled read-only lookup with its filters. Use lookup "name" followed by a JSON object.',
          );
        const tools = (
          await this.ctx.databaseTools.list(scope.tenantId, scope.userId)
        ).filter(
          (t) =>
            t.name === match[1] &&
            (!config || config.databaseToolIds.includes(t.id)),
        );
        if (tools.length !== 1)
          return review(
            "Select one approved database lookup by its exact name.",
          );
        let args;
        try {
          args = JSON.parse(match[2] ?? "{}");
        } catch {
          return review("Supply the lookup filters as a JSON object.");
        }
        return await call({
          id: first,
          input: { target: tools[0]!.id, arguments: args },
        });
      }
      if (
        first === "research" &&
        !noWeb &&
        !this.task.follow &&
        !this.attachments.length &&
        !/https:\/\//i.test(query) &&
        !this.task.explicit.some((i) =>
          ["memory", "knowledge", "document", "spreadsheet", "file"].includes(
            i,
          ),
        )
      ) {
        const consent =
          scope.allowResearch ??
          (config
            ? config.boundaries?.allowExternalResearch === true
            : (await this.ctx.skills.preferences(scope.tenantId, scope.userId))
                .researchEnabled);
        if (
          enabled(first) &&
          consent &&
          (await this.ctx.skills.provider()).enabled
        ) {
          scope.allowResearch = true;
          return await call({
            id: first,
            input: {
              query:
                webQuery(query)?.query ??
                query
                  .replace(/^search (?:the )?web( for)?\s*/i, "")
                  .slice(0, 1000),
              readPages: true,
            },
          });
        }
      }
      if (
        first === "documents" &&
        enabled(first) &&
        /^(?:search|find|list excerpts)/i.test(query)
      )
        return await call({ id: first, input: { query } });
      if (
        first === "knowledge" &&
        enabled(first) &&
        (config?.knowledgeBaseIds ?? scope.kbIds)?.length &&
        !this.task.follow
      )
        return await call({ id: first, input: { query } });
      if (
        first === "memory" &&
        enabled(first) &&
        scope.memoryAccess &&
        /^(?:what do you (?:remember|know) about me|recall my preferences)/i.test(
          query,
        )
      )
        return await call({ id: first, input: { query } });
      const direct = await invoke(scope, query);
      if (direct) return direct;
      if (first === "documents" && !this.attachments.length)
        return review("Attach a readable document to continue.");
      if (first === "research" && !noWeb)
        return review(
          "Enable live web research in Skills & Integrations and provide a public query to verify current information.",
        );
      if (
        (first === "vision" || first === "ocr" || first === "transcribe") &&
        /this|attached|transcribe|scan|الصورة/i.test(query)
      )
        return review(
          "Attach a supported file and enable " +
            first +
            " in Skills & Integrations.",
        );
      if (
        first === "knowledge" &&
        !(config?.knowledgeBaseIds ?? scope.kbIds)?.length
      )
        return review("Select an authorized knowledge base to search.");
      if (first === "desktop_apps" || first === "browser_read")
        return review(
          "Use a connected desktop or VS Code project and review the action there. Nothing ran.",
        );
      return null;
    } catch (e) {
      signal.throwIfAborted();
      if (
        e instanceof AppError &&
        ["unavailable", "insufficient_resources"].includes(e.code)
      ) {
        this.fallbacks.push("Skill unavailable. Requested setup or retry.");
        return review(e.message + " Check Skills & Integrations and retry.");
      }
      throw e;
    }
  }
  record(result: SkillResult) {
    if (
      result.skill === "research_unavailable" ||
      result.skill === "routing_review"
    )
      result.status = "needs_review";
    if (
      result.skill &&
      [
        "project_boundaries",
        "semantic_policy",
        "research_unavailable",
        "routing_review",
      ].includes(result.skill)
    ) {
      this.failure = result.skill;
      this.reason = "Authorization, setup or input needs review.";
      this.verification = "review required";
    }
    if (result.runId && result.skill) {
      this.tools.push(result.skill);
      this.stages.push({ stage: result.skill });
      if (this.verification !== "matched amounts")
        this.verification =
          result.status === "needs_review"
            ? "review required"
            : result.skill === "calculate"
              ? "calculated"
              : result.skill === "coding" &&
                  (result.data as { passed?: boolean })?.passed
                ? "tests passed"
                : "skill completed";
      this.reason = "Used authorized skills · " + this.tools.join(", ") + ".";
    }
    this.sources = result.citations?.length ?? 0;
  }

  async prepare(
    input: PrepareInput,
    run: (input: PrepareInput) => Promise<Prepared>,
    options: Partial<CompletionParams> = {},
  ) {
    this.phase = "admission";
    const start = performance.now();
    const cfg = input.config;
    const pinned = cfg?.adapterId
      ? cfg.modelId
      : (this.r.pin ?? (this.p.mode === "manual" ? cfg?.modelId : null));
    if (this.p.mode === "manual" && !pinned && !cfg) {
      const m = await this.ctx.models.defaultModel("chat");
      if (!m)
        throw AppError.unavailable(
          "Select an installed model for Manual mode.",
        );
      this.r.pin = m.id;
    }
    const fixed = pinned ?? this.r.pin;
    const prof = profile(
      cfg?.boundaries ? cfg.profile : (input.profileId ?? cfg?.profile),
    );
    const temperature = cfg?.boundaries
      ? cfg.temperature
      : (input.temperature ??
        (input.spoken ? 0 : (cfg?.temperature ?? prof.temperature)));
    const maxTokens = cfg?.boundaries
      ? Math.min(
          input.maxTokens ?? Infinity,
          cfg.maxOutputTokens ?? prof.maxOutputTokens,
        )
      : (input.maxTokens ?? cfg?.maxOutputTokens ?? prof.maxOutputTokens);
    const all = await profiles(
      this.ctx,
      this.r.tenantId,
      this.r.userId,
      this.r.signal,
      {
        task: this.task,
        limits: {
          allowed: fixed ? [fixed] : cfg?.adaptiveModels,
          adapter: cfg?.adapterId,
          minimum: estimateTokens(this.r.query) + 128,
          temperature,
          maxTokens,
          topP: options.topP ?? 1,
          thinking: resolveEffort(input.effort, prof, this.r.query) !== "low",
          structured:
            !!options.responseFormat || !!cfg?.boundaries?.responseFormat,
        },
      },
    );
    const available = all.filter((x) => !x.reason).map((x) => x.candidate);
    const ranked = rank(this.task, available, this.p);
    this.routingMs = Math.round((performance.now() - start) * 100) / 100;
    this.candidates = ranked.scores;
    this.reason = fixed ? "Kept the explicit model or adapter." : ranked.reason;
    if (this.evolution && !fixed && !this.r.api && !this.r.selection && !cfg?.boundaries && !cfg?.adapterId && this.p.mode !== "manual") {
      this.ticket = await this.evolution.choose({...this.r,labels:this.task.labels,allowed:this.candidates.map(c=>c.id),fast:this.p.mode==="fast"});
      if (this.ticket) {
        const id=this.ticket.ref.modelId;
        this.candidates.sort((a,b)=>Number(b.id===id)-Number(a.id===id));
        this.reason = "Verified "+this.ticket.category+" champion · "+this.ticket.generation+" · "+this.ticket.stage+"%";
      }
    }
    if (!this.candidates.length)
      throw AppError.unavailable(
        "No enabled model fits the current project, context and memory limits. Check the model files and runtime or reduce the request.",
      );
    const refs = [...(input.references ?? [])];
    if (this.partial) {
      const c = this.partial.citations![0]!;
      refs.unshift({
        chunkId: "computed",
        kbId: "attachment",
        documentId: c.documentId,
        title: c.title,
        version: c.version,
        heading: "Computed statistics",
        text: this.partial.text,
        score: 1,
        semanticRank: null,
        lexicalRank: null,
      });
    }
    const next = async (): Promise<Prepared> => {
      for (;;) {
        const c = this.candidates[this.candidateIndex]!;
        this.selected = c;
        this.checked.clear();
        try {
          const m = await this.ctx.models.require(c.id);
          if (m.sha256 !== c.sha)
            throw AppError.unavailable("Model changed during routing.");
          if (this.ticket && this.ticket.ref.modelId !== c.id) this.ticket=undefined;
          if (c.metric || this.ticket) await verifiedIdentity(m, this.r.signal);
          const prepared = await run({
            ...input,
            signal: this.r.signal,
            references: refs,
            route: this,
            champion: this.ticket?.ref.adapterId ? {id:this.ticket.ref.adapterId,userId:this.ticket.owner,sha256:this.ticket.sha!} : undefined,
            modelId: c.id,
            config: cfg ? { ...cfg, modelId: c.id } : null,
          });
          prepared.params = { ...prepared.params, topP: 1, ...options };
          if (prepared.model.id !== c.id || prepared.model.sha256 !== c.sha) {
            prepared.lease.release();
            throw AppError.unavailable("Model changed during selection.");
          }
          this.sources = prepared.citations.length;
          if (
            this.partial &&
            (!prepared.citations.some(
              (x) => x.section === "Computed statistics",
            ) ||
              !prepared.citations.some(
                (x) =>
                  x.documentId !== this.partial?.citations?.[0]?.documentId,
              ))
          ) {
            prepared.lease.release();
            throw AppError.invalid(
              "Computed statistics exceed available context.",
            );
          }
          if (c.metric && prepared.lease.ctxPerSlot !== c.context) {
            prepared.lease.release();
            throw AppError.unavailable(
              "Worker context changed after evidence selection.",
            );
          }
          const w = this.ctx.engine.pool
            .status()
            .find((w) => w.id === prepared.lease.workerId);
          this.timing = {
            loadMs: c.warm ? 0 : (w?.loadMs ?? null),
            context: prepared.lease.ctxPerSlot,
            memoryBytes: w?.estimateBytes,
          };
          this.phase = "inference";
          this.stages.push({ stage: "generation", model: c.id });
          return prepared;
        } catch (e) {
          if (this.ticket && !this.r.signal.aborted) {
            const failed=this.ticket;
            this.ticket=undefined;
            const critical=/adapter|model changed|checksum|artifact|missing|unauthorized/i.test((e as Error).message);
            await this.evolution?.health(failed,this.id,critical?"load":"failure",Date.now()-this.started).catch(()=>{});
            this.reason="Champion unavailable. Using eligible fallback.";
            if (failed.ref.adapterId) continue;
          }
          if (!this.retry(e)) throw e;
        }
      }
    };
    this.prepareAgain = next;
    return next();
  }
  private retry(e: unknown) {
    if (
      this.r.signal.aborted ||
      this.attempts >= this.p.retries ||
      !this.candidates[this.candidateIndex + 1]
    )
      return false;
    if (
      e instanceof AppError &&
      e.status < 500 &&
      !["not_found", "rate_limited"].includes(e.code) &&
      !/context/i.test(e.message)
    )
      return false;
    if (this.reasoning && !this.reasoning.retry()) return false;
    this.attempts++;
    this.candidateIndex++;
    this.fallbacks.push(
      (e instanceof AppError ? e.code : "inference failure") +
        " → alternate model",
    );
    return true;
  }
  private collect(text: string) {
    for (const token of text.match(/\d+(?:\.\d+)?/g) ?? [])
      this.checked.add(token);
  }
  async *events(prepared: Prepared, editorStream = false): AsyncGenerator<StreamEvent> {
    let exposed = false,
      corrected = false;
    for (;;) {
      const { lease, params } = prepared;
      const inspect =
        !!this.reasoning?.buffer && !params.responseFormat && !this.partial;
      const buffered = !!params.responseFormat || !!this.partial || inspect;
      let text = "",
        end: Extract<StreamEvent, { type: "done" }> | undefined;
      try {
        if (this.reasoning)
          params.maxTokens = this.reasoning.reserve(params.maxTokens);
        for await (const ev of streamCompletion(lease, params, this.r.signal)) {
          if (ev.type === "done") {
            end = ev;
            this.reasoning?.settle(
              params.maxTokens,
              ev.usage?.completion_tokens,
            );
            if (this.timing)
              this.timing.tokensPerSecond = ev.timings?.predicted_per_second;
          } else if (ev.type === "delta") {
            if (this.timing) this.timing.ttftMs ??= Date.now() - this.started;
            text += ev.content;
            if (!buffered) {
              exposed = true;
              yield ev;
            }
          }
        }
        // Only the streaming workspace builder understands incomplete source strings.
        // Return length explicitly so it can resume before validating a complete file.
        const schema = (params.responseFormat as {
          json_schema?: { name?: string; schema?: { required?: string[] } };
        } | undefined)?.json_schema;
        if (
          editorStream && this.r.selection && !this.partial && !inspect &&
          schema?.name === "workspace" &&
          schema.schema?.required?.length === 1 &&
          schema.schema.required[0] === "content" &&
          end?.finishReason === "length" && /^\s*\{\s*"content"\s*:\s*"/.test(text)
        ) {
          this.verification = "partial";
          yield { type: "delta", content: text };
          yield end;
          return;
        }
        const verdict = inspect
          ? this.reasoning!.inspect(text, this.selected?.metric ?? null)
          : "ok";
        if (verdict === "disputed")
          text +=
            "\n\nThe supplied context contains potentially conflicting values. Check scope and dates before relying on them.";
        const mismatch =
          this.partial &&
          (text.match(/\d+(?:\.\d+)?/g) ?? []).some(
            (n) => !this.checked.has(n) && Number(n) > this.sources,
          );
        if (
          !end ||
          verdict === "revise" ||
          verdict === "stop" ||
          !validate(text, params.responseFormat) ||
          mismatch ||
          (buffered && end.finishReason === "length")
        ) {
          if (
            !exposed &&
            buffered &&
            !corrected &&
            verdict !== "stop" &&
            this.attempts < this.p.retries &&
            (!this.reasoning || this.reasoning.retry())
          ) {
            corrected = true;
            this.attempts++;
            this.fallbacks.push("Validation failed → corrected instructions");
            params.messages = [
              ...params.messages,
              {
                role: "user",
                content: params.responseFormat
                  ? "Return only valid JSON with all required fields."
                  : inspect
                    ? this.reasoning!.correction
                    : "Use only numbers present in the cited source excerpts. Do not extrapolate.",
              },
            ];
            continue;
          }
          if (inspect && end) {
            if (end.finishReason === "length")
              this.reasoning!.failures.push("generation limit");
            this.reasoning!.limitations.add(
              "Response could not be substantiated",
            );
            this.verification = "partial";
            yield {
              type: "delta",
              content:
                (end.finishReason === "length"
                  ? "The answer was truncated before verification. "
                  : "I could not verify the complete answer against the available evidence. ") +
                (this.sources
                  ? "Check the cited source passages before relying on the result."
                  : "Please provide the missing source or narrow the question."),
            };
            yield { ...end, finishReason: "stop" };
            return;
          }
          throw AppError.unavailable(
            "Response validation failed. Simplify the requested output or try another model.",
          );
        }
        if (buffered) {
          this.verification = this.partial
            ? "numeric source check only"
            : inspect
              ? "reviewed evidence"
              : "JSON shape checked";
          yield { type: "delta", content: text };
        }
        yield end;
        return;
      } catch (e) {
        if (exposed || !this.retry(e)) {
          const partial = this.partialAnswer(e);
          if (partial) {
            yield { type: "delta", content: partial };
            yield {
              type: "done",
              finishReason: "stop",
              usage: null,
              timings: null,
            };
            return;
          }
          throw e;
        }
        lease.release();
        Object.assign(prepared, await this.prepareAgain!());
      }
    }
  }
  summary(outcome: string) {
    return {
      reasoning: this.reasoning?.summary(outcome),
      recorded: this.p.history,
      id: this.id,
      category: this.task.category,
      level: this.task.level,
      mode: this.p.mode,
      model: this.selected?.name ?? null,
      reason: this.reason,
      tools: this.tools,
      sources: this.sources,
      sourceKinds: this.sourceKinds,
      context: this.context,
      verification: this.verification,
      fallbacks: this.fallbacks,
      elapsedMs: Date.now() - this.started,
      outcome,
    };
  }
  async finish(outcome: string) {
    if (this.saved) return this.summary(outcome);
    this.saved = true;
    if (this.r.signal.aborted) outcome = "cancelled";
    if (this.verification === "partial") outcome = "partial";
    if (this.ticket && outcome!=="cancelled") {
      await this.evolution?.health(this.ticket,this.id,outcome==="complete"?"complete":"failure",Date.now()-this.started).catch(()=>{});
    }
    const summary = this.summary(outcome);
    if (this.p.history) {
      const decision = {
        ...summary,
        timing: this.timing,
        sha: this.selected?.sha,
        adapterId: this.ticket?.ref.adapterId ?? this.r.config?.adapterId ?? null,
        version,
        revision: this.revision,
        task: this.task,
        alternatives: this.candidates,
        selectedId: this.selected?.id,
        required: this.required,
        stages: this.stages,
        attachmentCount: this.attachments.length,
        knowledgeBases: this.kbCount,
        requiredKnowledge: this.requiredKnowledge,
        selectionMs: this.routingMs,
        strategy: this.stages.map((s) => s.stage),
        retryLimit: this.p.retries,
        failure:
          this.failure ??
          (outcome === "failed" ? this.phase : (this.fallbacks[0] ?? null)),
        recovered: this.fallbacks.length > 0 && outcome === "complete",
      };
      await this.ctx.db.run(
        "INSERT INTO routing_decisions(id,tenant_id,user_id,conversation_id,agent_id,channel,category,outcome,verified,decision,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        [
          this.id,
          this.r.tenantId,
          this.r.userId,
          this.r.conversationId ?? null,
          this.r.agentId ?? null,
          this.r.api ? "api" : "studio",
          this.task.category,
          outcome,
          ["calculated", "tests passed", "matched amounts"].includes(
            this.verification,
          ) && outcome === "complete"
            ? "true"
            : "false",
          JSON.stringify(decision),
          nowIso(),
        ],
      );
    }
    return summary;
  }
}
