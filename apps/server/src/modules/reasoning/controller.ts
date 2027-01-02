import { precedence } from "./dependencies";
import { compareTable } from "./comparison";
import { AppError } from "../shared";
import type { Policy, Candidate } from "../orchestration/policy";
import type { Task } from "../orchestration/classify";
import type { Services } from "../orchestration/profiles";
import type { Invocation } from "../orchestration/tools";
import { requestsR } from "../skills/science-intent";
import type { SkillResult, SkillScope } from "../skills";
import { storeFile } from "../skills/files";
import { readTables } from "../skills/data";
import { meter } from "../skills/inference-budget";
import { numeric, close } from "./numeric";
import { Plan, step } from "./graph";
import { analyze } from "./analysis";
import { diagnose, understand, logic, repair } from "./assignment";
import {
  auditAnswer,
  digestBytes,
  reconcileSources,
  supplied,
  type Claim,
  type Source,
} from "./evidence";
type Call = (arg: Invocation) => Promise<SkillResult | null>;
type Turn = { role: string; content: string };
const review = (text: string): SkillResult => ({
  skill: "verification",
  status: "needs_review",
  text,
});
const received = (r: unknown) => !!(r as SkillResult)?.runId;
export class Controller {
  readonly assignment: ReturnType<typeof understand>;
  readonly claims: Claim[] = [];
  private premises: Claim[] = [];
  private premise(statement: string, status: Claim["status"], method: string) {
    this.premises.push({
      statement,
      status,
      method,
      source: "user input",
      location: "current turn",
      retrievedAt: new Date().toISOString(),
    });
  }
  readonly operations: string[] = [];
  readonly failures: string[] = [];
  readonly corrections: string[] = [];
  readonly limitations = new Set<string>();
  readonly methods = new Set<string>();
  readonly tools: string[] = [];
  readonly signal: AbortSignal;
  private excerpts: string[] = [];
  private memory: string[] = [];
  private meter?: ReturnType<typeof meter>;
  private consumed = 0;
  private attempts = 0;
  private seen = new Set<string>();
  private scope?: SkillScope;
  private reliability?: Candidate["metric"];
  constructor(
    private ctx: Services,
    readonly q: string,
    t: Task,
    readonly policy: Policy,
    files: string[],
    tools: string[],
    readonly history: Turn[],
    signal: AbortSignal,
  ) {
    this.assignment = understand(q, t, policy, tools, files);
    for (const clause of this.assignment.assumptions)
      this.premise(clause, "assumed", "user assertion");
    this.signal = AbortSignal.any([
      signal,
      AbortSignal.timeout(policy.maxTimeMs),
    ]);
  }
  get active() {
    return this.assignment.strategy !== "direct";
  }
  get update() {
    if (!this.active) return;
    if (this.assignment.calculations.length) return "Checking calculations…";
    if (this.assignment.available.length)
      return "Reviewing attachments and checking evidence…";
    return (
      {
        investigative: "Checking for conflicting evidence…",
        comparative: "Comparing alternatives…",
        extended: "Reviewing dependencies and deliverables…",
        decomposed: "Checking inputs and dependencies…",
        verified: "Checking available evidence…",
      } as Record<string, string>
    )[this.assignment.strategy];
  }
  bind(s: SkillScope) {
    this.scope = s;
    s.signal = this.signal;
    s.tokenBudget = Math.min(
      s.tokenBudget ?? 8192,
      this.policy.maxTokens - this.consumed,
    );
    this.meter = meter(s);
    this.meter.remaining = Math.min(this.meter.remaining, s.tokenBudget);
    s.checks = {
      deep: this.assignment.deep,
      remaining: () => this.policy.maxToolCalls - this.tools.length,
      spend: (id: string) => {
        this.signal.throwIfAborted();
        if (this.tools.length >= this.policy.maxToolCalls)
          throw AppError.unavailable(
            "The tool limit was reached. Remaining operations are unverified.",
          );
        this.tools.push(id);
      },
      retry: () => this.retry(),
    };
  }
  retry() {
    if (this.attempts >= this.policy.retries) return false;
    this.attempts++;
    return true;
  }
  reserve(limit: number) {
    this.signal.throwIfAborted();
    const n = Math.min(
      limit,
      this.policy.maxTokens -
        this.consumed -
        (this.meter?.completion_tokens ?? 0),
    );
    if (n <= 0)
      throw AppError.unavailable(
        "Inference budget exhausted. Remaining output is unverified.",
      );
    this.consumed += n;
    return n;
  }
  settle(limit: number, used?: number) {
    this.consumed -= Math.max(0, limit - (used ?? limit));
  }
  sources(excerpts: string[], memory: string[]) {
    this.excerpts = excerpts;
    this.memory = memory;
    this.assignment.supported = [...excerpts, ...memory];
  }
  get correction() {
    const last = this.failures.at(-1);
    return last === "word limit"
      ? "Shorten the answer to the requested word limit. Keep the supported facts."
      : last === "missing file"
        ? "Disclose the missing file. Do not claim it exists."
        : "Keep only supported figures and verbatim quotations. Cite only supplied reference numbers. Distinguish proposals from completed work.";
  }
  get buffer() {
    return (
      this.active &&
      (this.excerpts.length > 0 ||
        this.memory.length > 0 ||
        this.assignment.deep ||
        this.assignment.strategy === "investigative" ||
        this.assignment.strategy === "extended" ||
        this.assignment.strategy === "comparative")
    );
  }
  inspect(text: string, metric: Candidate["metric"]) {
    this.reliability = metric;
    const evidence = [...this.excerpts, ...this.memory];
    const claims = auditAnswer(text, this.excerpts);
    if (this.memory.length)
      for (const c of claims)
        if (
          c.status === "unverified" &&
          !/\[\d+\]/.test(c.statement) &&
          auditAnswer(c.statement, this.memory)[0]?.status ===
            "partially supported"
        )
          c.status = "partially supported";
    const checks = claims.filter(
      (c) =>
        c.status === "unverified" &&
        (evidence.length || /\[\d+\]/.test(c.statement)),
    );
    if (claims.length) this.methods.add("citation and figure checks");
    const needsFile =
      /\b(?:create|deliver|export|generate)\b.{0,60}\b(?:downloadable|file|pdf|xlsx|docx)\b/i.test(
        this.q,
      );
    if (
      needsFile &&
      !this.tools.some((k) => ["export", "data", "science"].includes(k))
    )
      this.limitations.add("No artifact receipt");
    const max = this.q.match(
      /\b(?:at most|no more than|maximum of)\s+(\d+)\s+words\b/i,
    );
    const tooLong = max && text.trim().split(/\s+/).length > +max[1]!;
    if (tooLong) this.limitations.add("Word limit exceeded");
    else this.limitations.delete("Word limit exceeded");
    const invalid =
      !!tooLong ||
      this.limitations.has("No artifact receipt") ||
      checks.length > 0 ||
      (/\bI (?:successfully )?(?:ran the tests|searched the web|created the file|deployed|executed the code)\b/i.test(
        text,
      ) &&
        this.tools.length === 0);
    if (invalid) {
      this.failures.push(
        tooLong
          ? "word limit"
          : needsFile
            ? "missing file"
            : "unsupported claim",
      );
      const key = digestBytes(text);
      if (this.seen.has(key)) return "stop";
      this.seen.add(key);
      return "revise";
    }
    if (this.failures.includes("unsupported claim"))
      this.corrections.push("unsupported detail removed");
    this.claims.push(...claims);
    if (!evidence.length && claims.length)
      this.limitations.add("No external corroboration");
    if (this.assignment.deep && (evidence.length || this.history.length > 1)) {
      const history = this.history
        .slice(-5)
        .map((m) => m.content)
        .filter(
          (s) => s.length < 1500 && /\b(?:rate|cap|limit|payment)\b/i.test(s),
        );
      const map = reconcileSources(
        [...evidence, ...history, text].map((s, i) => ({
          id: String(i),
          text: s,
          title: "Context",
        })),
        true,
      );
      if (map.conflict) {
        this.limitations.add("Possible conflict across supplied context");
        return "disputed";
      }
    }
    return "ok";
  }
  async run(steps: ConstructorParameters<typeof Plan>[0]) {
    const plan = await new Plan(
      steps,
      this.signal,
      this.policy.retries - this.attempts,
    ).execute(this.assignment.deep ? 2 : 1);
    for (const [id, state] of plan.status)
      if (state === "complete") this.operations.push(id);
      else if (state !== "skipped") this.limitations.add(id + " " + state);
    this.failures.push(...plan.failures);
    this.corrections.push(...plan.corrections);
    this.attempts += plan.retriesUsed;
    return plan;
  }
  async solve(call: Call, enabled: (id: string) => boolean) {
    const s = this.scope!,
      q = this.q,
      files = this.assignment.available;
    if (
      !this.active ||
      s.manualOnly ||
      (s.config?.boundaries?.responseFormat &&
        s.config.boundaries.responseFormat !== "Clear, concise answers") ||
      (s.config?.boundaries && s.config.boundaries.mode !== "general")
    )
      return;
    const personal =
      !s.config && !s.apiKeyId && !!s.userId && !!s.conversationId;
    if (
      personal &&
      !files.length &&
      !this.assignment.tools.length &&
      this.assignment.strategy === "extended"
    ) {
      const order = precedence(q);
      if (order) {
        this.methods.add("dependency validation");
        if (order.cycle) {
          this.failures.push("circular dependency");
          return review(order.text);
        }
        this.operations.push("ordered proposal");
        return { text: order.text, skill: "verification" };
      }
    }
    if (
      personal &&
      enabled("data") &&
      this.assignment.strategy === "comparative"
    ) {
      const decision = await compareTable(q, this.signal);
      if (decision) {
        this.methods.add("constraint and dominance checks");
        this.operations.push("compared feasible alternatives");
        if (decision.missing) {
          this.assignment.unknown.push("criteria");
          return review(decision.text);
        }
        return { text: decision.text, skill: "verification" };
      }
    }
    const refs = personal && supplied(q);
    if (refs && enabled("documents")) {
      const report = reconcileSources(refs, this.assignment.deep);
      this.claims.push(...report.claims);
      this.operations.push("compared supplied passages");
      this.methods.add("source fidelity");
      if (report.conflict) this.limitations.add("Precedence unresolved");
      return {
        text: report.text.split("\n\nReviewed ")[0]!,
        skill: "verification",
        status:
          report.conflict || report.incomplete
            ? ("needs_review" as const)
            : ("complete" as const),
      };
    }
    const previous = this.history
      .slice(0, -1)
      .findLast((m) => m.role === "user")?.content;
    const c = numeric(q, previous);
    if (
      c &&
      enabled("calculate") &&
      (!s.config || !s.config.boundaries?.semanticValidation) &&
      !this.assignment.tools.some(
        (id) => id !== "calculate" && id !== "research",
      )
    ) {
      if ("need" in c) {
        this.assignment.unknown.push(c.need);
        this.limitations.add("Missing input or undefined operation");
        return review(c.need);
      }
      if (!Number.isFinite(c.result) || Math.abs(c.result) > 1e100)
        return review("Inputs exceed the numerical range.");
      let result: SkillResult | null = null;
      const invoke = async (expression: string) => {
        result = await call({ id: "calculate", input: { expression } });
        if (!result?.runId || result.skill !== "calculate")
          throw AppError.forbidden(
            "Calculation did not receive an authorized skill receipt.",
          );
        return result;
      };
      const valid = (r: unknown) => {
        const v = ((r as SkillResult)?.data as { result: number })?.result;
        return close(v, c.result) && c.reverse(v);
      };
      const plan = await this.run([
        step(
          "independent check",
          [],
          "local",
          "finite inverse or second evaluation",
          () => c.reverse(c.result),
          Boolean,
        ),
        step(
          "calculation",
          [],
          "calculate",
          "reconciled value",
          () => invoke(c.expression),
          valid,
          {
            inputs: [c.expression],
            retries: 1,
            alternative: c.alternative
              ? () => invoke(c.alternative!)
              : undefined,
          },
        ),
        step(
          "reconcile",
          ["independent check", "calculation"],
          "local",
          "inverse and tolerance",
          () => valid(result),
          Boolean,
        ),
      ]);
      if (!plan.values.get("reconcile"))
        return review(
          "I couldn't independently verify the calculation. Check the inputs and calculator availability.",
        );
      this.methods.add("independent arithmetic");
      const receipt = plan.values.get("calculation") as SkillResult;
      this.claims.push({
        source: receipt.runId!,
        statement: c.explain,
        result: c.result,
        status: "verified",
        location: "result",
        method: "recomputation",
        retrievedAt: new Date().toISOString(),
      });
      if (c.assumption === false) {
        this.failures.push("incorrect premise");
        this.premise(q, "contradicted", "independent arithmetic");
      }
      const prior = this.history
        .slice(0, -1)
        .findLast((m) => m.role === "assistant");
      const earlier = prior?.content.match(
        /=\s*\**(-?\d+(?:\.\d+)?)\**%?\.?$/,
      )?.[1];
      const corrected =
        c.explain.startsWith("I rechecked") &&
        earlier !== undefined &&
        !close(+earlier, c.result) &&
        !close(+earlier, +c.result.toFixed(2));
      if (corrected) this.corrections.push("prior calculation");
      const prefix =
        c.assumption === false ? "No. " : c.assumption === true ? "Yes. " : "";
      const note = plan.corrections.length
        ? " The first calculation failed. The revised expression passed the independent check."
        : "";
      const format = this.assignment.format.join(" ");
      const answer = /table/i.test(format)
        ? "| Expression | Result |\n|---|---|\n| " +
          c.expression +
          " | " +
          c.explain +
          " |"
        : /step.by.step|detailed/i.test(format)
          ? "1. Evaluate " +
            c.expression +
            ".\n2. " +
            c.explain +
            ".\n3. Independent check passed."
          : c.explain;
      return {
        ...receipt,
        text:
          (corrected
            ? "My previous result did not match the original inputs. "
            : "") +
          prefix +
          answer +
          note,
      };
    }
    if (!personal) return;
    if (!files.length && !this.assignment.tools.length) {
      const inference = logic(q) ?? diagnose(q);
      if (inference) {
        this.premise(inference, "inferred", "premise check");
        this.methods.add("premise check");
        this.operations.push("examined premises");
        return { skill: "verification", text: inference };
      }
    }
    const js = q.match(
      /^(?:debug|fix|repair)[^\n\x60]{0,120}\b(?:run|test)\b[^\x60]*\x60{3}(?:js|javascript|ts|typescript)\s+([\s\S]{1,18000}?)\x60{3}\s*$/i,
    )?.[1];
    if (js && enabled("coding") && js.includes("nexus:test")) {
      s.inlineCheck = true;
      s.inlineTypes = /\x60{3}(?:ts|typescript)\s/i.test(q);
      const run = (inlineTest: string) =>
        call({ id: "coding", input: { inlineTest } });
      const first = await run(js);
      if (!first?.runId || first.skill !== "coding") return first;
      const before = first.data as {
        passed: boolean;
        assertions: number;
        tests: { name: string; passed: boolean }[];
      };
      this.operations.push("original sandbox tests");
      if (s.inlineTypes) this.methods.add("isolated TypeScript diagnostics");
      if (before.tests.length) this.methods.add("QuickJS tests");
      if (before.passed) return first;
      const fix = s.inlineTypes ? undefined : repair(js);
      this.failures.push("failing test");
      if (!fix || !this.retry() || !s.checks?.remaining()) return first;
      const candidate = await run(fix.updated);
      const after = candidate?.data as typeof before;
      if (
        !candidate?.runId ||
        !after?.passed ||
        !before.tests.length ||
        after.assertions < before.assertions ||
        after.tests.length !== before.tests.length ||
        before.tests.some((t, i) => after.tests[i]?.name !== t.name)
      )
        return {
          ...first,
          text: first.text + "\nCandidate did not pass unchanged tests.",
        };
      this.corrections.push("operator repair");
      this.operations.push("regression tests");
      return {
        ...candidate,
        text:
          first.text +
          "\n\n" +
          fix.reason +
          "\n\n    " +
          fix.code +
          "\n\n" +
          candidate.text +
          "\nTested in isolation. No workspace files changed.",
      };
    }
    if (
      files.length &&
      enabled("data") &&
      /on.time|punctual|regression|monte carlo|classification|cluster|hypothesis|cross.validation|feature importance|sensitivity|forecast|optimi[sz]|minimi[sz]|maximi[sz]/i.test(
        q,
      ) &&
      !requestsR(q) &&
      !/\b(?:python|using sql|compare.*contract|chart)\b/i.test(q) &&
      files.some((f) => /\.(xlsx|csv|tsv)$/i.test(f))
    ) {
      if (this.assignment.tools.includes("science") && !enabled("science"))
        return;
      if (files.filter((f) => /\.(xlsx|csv|tsv)$/i.test(f)).length > 1)
        return review(
          "Which dataset should I analyze? Select one table for this calculation.",
        );
      return this.data(call, s);
    }
    if (
      files.length &&
      enabled("documents") &&
      this.assignment.tools.length <= 1 &&
      /amendment|conflict|precedence|contract|rate schedule|incentive|exceptions|footnotes/i.test(
        q,
      ) &&
      !/^search|^find/i.test(q)
    )
      return this.documents(call, s);
  }

  private async documents(call: Call, s: SkillScope) {
    const result = await call({
      id: "documents",
      input: { query: this.q.slice(0, 1000) },
    });
    if (!received(result) || !result || result.skill !== "documents")
      return result;
    const files = await this.ctx.attachments.list(
      s.tenantId,
      s.userId!,
      s.conversationId!,
    );
    const inputs = files
      .slice(0, 8)
      .filter((f) => /\.(pdf|docx|txt|md|html)$/i.test(f.filename));
    const sources: Source[] = [];
    if (inputs.length) {
      const steps = inputs.map((f, i) =>
        step(
          "read original " + (i + 1),
          [],
          "documents",
          "current version and digest",
          async (signal) => {
            const file = await this.ctx.attachments.download(
              s.tenantId,
              s.userId!,
              s.conversationId!,
              f.id,
            );
            signal.throwIfAborted();
            if (!file.extracted_text || digestBytes(file.content) !== f.sha256)
              return;
            return {
              id: f.id,
              title: f.filename,
              text: file.extracted_text,
              version: [s.tenantId, s.userId, f.id, f.sha256].join(":"),
            };
          },
          Boolean,
          { inputs: [f.id, f.sha256] },
        ),
      );
      const plan = await this.run(steps);
      let size = 0;
      for (const entry of steps) {
        const src = plan.values.get(entry.id) as Source | undefined;
        if (src && (size += src.text.length) <= 1000000) sources.push(src);
      }
    }
    if (!sources.length)
      return {
        ...result,
        status: "needs_review" as const,
        text:
          result.text + "\nOriginal document coverage could not be verified.",
      };
    const report = reconcileSources(sources, this.assignment.deep);
    this.methods.add("source digest and exact passage check");
    this.operations.push("document coverage", "compared provisions");
    this.claims.push(...report.claims);
    if (report.conflict) this.limitations.add("Conflicting provisions");
    if (report.incomplete || sources.length < files.length)
      this.limitations.add("Incomplete coverage");
    return {
      ...result,
      citations: report.citations,
      text:
        report.text +
        (sources.length < files.length
          ? "\nSome files could not be covered."
          : ""),
      status: this.limitations.size
        ? ("needs_review" as const)
        : ("complete" as const),
    };
  }
  private async data(call: Call, s: SkillScope) {
    const result = await call({ id: "data", input: { chart: false } });
    const source = (result?.data as { source?: { id: string; sha256: string } })
      ?.source;
    if (!result?.runId || result.skill !== "data" || !source) return result;
    const f = await this.ctx.attachments.download(
      s.tenantId,
      s.userId!,
      s.conversationId!,
      source.id,
    );
    if (digestBytes(f.content) !== source.sha256)
      throw AppError.invalid("Dataset changed during verification.");
    const tables = await readTables(f.filename, f.content);
    if (tables.length !== 1)
      return review("Select a single sheet for this analysis.");
    const rows = tables[0]!.rows;
    let analysis;
    try {
      const measured = (
        result.data as { analysis: { rows: number; duplicateRows: number } }
      ).analysis;
      let problem = "";
      const plan = await this.run([
        step(
          "record count",
          [],
          "data",
          "matched totals",
          () => measured.rows === rows.length - 1,
          Boolean,
        ),
        step(
          "compute",
          [],
          "local",
          "valid sample",
          () => {
            try {
              return analyze(rows, this.q);
            } catch (e) {
              problem = (e as Error).message;
              return null;
            }
          },
          Boolean,
        ),
      ]);
      analysis = plan.values.get("compute") as
        ReturnType<typeof analyze> | undefined;
      if (
        !analysis ||
        !plan.values.get("record count") ||
        analysis.duplicates !== measured.duplicateRows
      )
        throw Error(
          problem ||
            "Counts or duplicates differ. Check blank rows, whitespace and types.",
        );
    } catch (e) {
      this.limitations.add("Analysis prerequisites missing");
      return {
        ...result,
        status: "needs_review" as const,
        text: result.text + "\n\n" + (e as Error).message,
      };
    }
    if (analysis.records !== rows.length - 1 || !analysis.summary.length)
      return {
        ...result,
        status: "needs_review" as const,
        text: result.text + "\nOnly the descriptive analysis was completed.",
      };
    this.signal.throwIfAborted();
    const script =
      "import {readFileSync} from 'node:fs'\nconst analyze = " +
      analyze.toString() +
      "\nconst input=JSON.parse(readFileSync(process.argv[2],'utf8'))\nconsole.log(JSON.stringify(analyze(input.rows,input.question)))\n";
    const files = [];
    try {
      for (const [name, content] of [
        ["analysis.mjs", script],
        [
          "analysis.json",
          JSON.stringify({
            rows,
            question: this.q,
            sha256: source.sha256,
            analysis,
          }),
        ],
      ] as const) {
        files.push(
          await storeFile(this.ctx.db, s, {
            name,
            mime: name.endsWith(".json") ? "application/json" : "text/plain",
            content: Buffer.from(content),
          }),
        );
      }
    } catch {
      this.limitations.add("Reproduction export incomplete");
    }
    this.methods.add("dataset digest, schema and record count");
    this.operations.push("table quality", "deterministic analysis");
    if (analysis.issues.length) this.limitations.add("Data quality warnings");
    return {
      ...result,
      files,
      status: this.limitations.size
        ? ("needs_review" as const)
        : ("complete" as const),
      text: [
        ...analysis.summary,
        ...analysis.issues,
        result.text,
        files.length === 2
          ? "Reproduce with \x60node analysis.mjs analysis.json\x60. The input file includes the supplied table and question."
          : "Reproduction files incomplete.",
      ].join("\n\n"),
    };
  }
  async complete(result: SkillResult | null) {
    if (!result || !this.scope) return result;
    this.signal.throwIfAborted();
    const s = this.scope;
    if (
      this.active &&
      !s.config &&
      !result.files?.length &&
      /\b(?:create|deliver|export|generate)\b.{0,60}\b(?:downloadable|file|pdf|xlsx|docx)\b/i.test(
        this.q,
      )
    ) {
      this.limitations.add("No artifact receipt");
      result.status = "needs_review";
      result.text += "\n\nNo downloadable file was verified.";
    }
    for (const f of result.files ?? []) {
      const row = await this.ctx.db.get<{ content: Buffer }>(
        "SELECT content FROM generated_files WHERE id=? AND tenant_id=? AND " +
          (s.apiKeyId ? "api_key_id" : "user_id") +
          "=?",
        [f.id, s.tenantId, s.apiKeyId ?? s.userId!],
      );
      if (
        !row ||
        row.content.length !== f.size ||
        digestBytes(row.content) !== f.sha256
      ) {
        this.limitations.add("Missing or changed artifact");
        result.status = "needs_review";
        result.files = result.files?.filter((x) => x.id !== f.id);
        if (!s.config?.boundaries?.responseFormat)
          result.text += "\nA requested file failed verification.";
      } else this.methods.add("artifact size and digest");
    }
    if (
      result.runId &&
      result.skill === "coding" &&
      (result.data as { passed?: boolean })?.passed
    )
      this.methods.add("sandbox tests");
    if (
      result.skill === "document_source" &&
      (result.data as { coverage?: boolean })?.coverage
    ) {
      this.operations.push("original document coverage", "compared provisions");
      this.methods.add("source digest and passage check");
      if ((result.data as { conflict?: boolean }).conflict)
        this.limitations.add("Conflicting provisions");
    }
    if (result.skill === "research" && result.runId) {
      const { sources, clarification } = (result.data ?? {}) as {
        sources?: { kind: string; url: string }[];
        clarification?: boolean;
      };
      if (clarification) this.limitations.add("Search subject unclear");
      else if (!sources?.some((x) => x.kind === "page_excerpt"))
        this.limitations.add("No opened page evidence");
      else {
        this.methods.add("page excerpt review");
        const hosts = new Set(
          sources
            .filter((x) => x.kind === "page_excerpt" && x.url)
            .map((x) => new URL(x.url).hostname.replace(/^www\./, "")),
        );
        if (hosts.size === 1) this.limitations.add("One website only");
      }
    }
    if (result.status === "needs_review")
      this.limitations.add("Review required");
    return result;
  }
  summary(outcome: string) {
    this.assignment.state = outcome;
    const verified = this.claims.filter((c) => c.status === "verified").length;
    const confidence =
      this.limitations.has("No opened page evidence") ||
      this.limitations.has("Search subject unclear") ||
      this.assignment.unknown.length ||
      outcome === "failed"
        ? "insufficient evidence"
        : this.limitations.size ||
            this.claims.some(
              (c) =>
                c.status === "unverified" ||
                c.status === "disputed" ||
                c.status === "outdated",
            )
          ? "low"
          : verified && verified === this.claims.length
            ? "high"
            : this.methods.size ||
                (this.reliability &&
                  this.reliability.n >= 30 &&
                  this.reliability.lower > 0.8)
              ? "moderate"
              : "insufficient evidence";
    return {
      strategy: this.assignment.strategy,
      depth: this.assignment.deep ? "deep" : "standard",
      confidence,
      operations: this.operations,
      methods: [...this.methods],
      failures: this.failures,
      corrections: this.corrections,
      limitations: [...this.limitations],
      tools: this.tools,
      tokenReservations: this.consumed + (this.meter?.completion_tokens ?? 0),
      claims: this.claims.length,
      verified,
      claimStatuses: [...this.claims, ...this.premises].reduce<
        Record<string, number>
      >((counts, c) => {
        counts[c.status] = (counts[c.status] ?? 0) + 1;
        return counts;
      }, {}),
      sourceCount: new Set(this.claims.map((c) => c.source)).size,
      unknowns: this.assignment.unknown.length,
      trainingEligible: false,
    };
  }
}
