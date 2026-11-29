import os from "node:os";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { AppContext } from "../../context";
import {
  WorkerPool,
  planWorker,
  sha256OfFile,
  processMemoryBytes,
  type ResourceBudget,
  type WorkerModel,
} from "../engine";
import { complete } from "../chat/inference";
import { verifiedIdentity } from "../models/identity";
import { tryLease, releaseLease } from "../jobs";
import { AppError, newId, nowIso } from "../shared";
import { resourceSettingsHash } from "./configuration";

const GiB = 1024 ** 3;
const LOCK = "system:cpu-tuning";
export const TUNING_PROMPTS = [
  "Explain how a city library organizes and lends books to visitors. Write a detailed paragraph.",
  "Explain how water moves through the natural water cycle. Write a detailed paragraph.",
];
export type TuningSample = {
  threads: number;
  round: number;
  prompt: number;
  tokens: number;
  decodeMs: number;
  wallMs: number;
  outputHash: string;
  output: string;
  peakProcessBytes: number | null;
};
export type TuningReport = {
  id: string;
  startedAt: string;
  finishedAt: string;
  status: "measured" | "refused";
  error: string | null;
  settingsHash: string;
  hardwareHash: string;
  runtimeSha256: string;
  modelId: string;
  modelName: string;
  modelSha256: string;
  candidates: number[];
  baselineThreads: number;
  reservedBytes: number;
  availableAtStart: number;
  minimumAvailableBytes: number;
  samples: TuningSample[];
  scores: {
    threads: number;
    tokensPerSecond: number;
    relativeToBaseline: number;
  }[];
  recommendedThreads: number | null;
  reason: string;
};
type Dependencies = Pick<
  AppContext,
  | "config"
  | "db"
  | "settings"
  | "models"
  | "engine"
  | "automation"
  | "audit"
  | "log"
>;
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const hardwareHash = () =>
  digest(
    JSON.stringify([
      process.platform,
      process.arch,
      os.cpus()[0]?.model,
      os.availableParallelism(),
      os.totalmem(),
    ]),
  );

/** Compare the same fixed outputs; a short CPU probe does not establish a universal optimum. */
export function summarizeTuning(
  samples: TuningSample[],
  candidates: number[],
  baseline: number,
) {
  const expected = candidates.length * 4;
  if (
    samples.length !== expected ||
    candidates.some((threads) =>
      [0, 1].some((round) =>
        [0, 1].some(
          (prompt) =>
            samples.filter(
              (s) =>
                s.threads === threads &&
                s.round === round &&
                s.prompt === prompt,
            ).length !== 1,
        ),
      ),
    )
  )
    return {
      scores: [],
      recommendedThreads: null,
      reason:
        "The paired measurements are incomplete. No settings are recommended.",
    };
  if (
    samples.some(
      (s) => s.tokens < 16 || !Number.isFinite(s.decodeMs) || s.decodeMs <= 0,
    )
  )
    return {
      scores: [],
      recommendedThreads: null,
      reason:
        "Generation was too short or timing was unavailable. No settings are recommended.",
    };
  if (
    [0, 1].some(
      (prompt) =>
        new Set(
          samples
            .filter((s) => s.prompt === prompt)
            .map((s) => `${s.outputHash}:${s.tokens}`),
        ).size !== 1,
    )
  )
    return {
      scores: [],
      recommendedThreads: null,
      reason:
        "Outputs changed across thread counts or repetitions. No settings are recommended.",
    };
  const rates = candidates.map((threads) => {
    const rows = samples.filter((s) => s.threads === threads);
    return {
      threads,
      tokensPerSecond:
        (1000 * rows.reduce((n, s) => n + s.tokens, 0)) /
        rows.reduce((n, s) => n + s.decodeMs, 0),
    };
  });
  const base = rates.find((r) => r.threads === baseline)!;
  const scores = rates.map((r) => ({
    ...r,
    relativeToBaseline: r.tokensPerSecond / base.tokensPerSecond,
  }));
  scores.sort(
    (a, b) => b.tokensPerSecond - a.tokensPerSecond || a.threads - b.threads,
  );
  const winner = scores[0]!;
  if (winner.threads === baseline)
    return {
      scores,
      recommendedThreads: baseline,
      reason:
        "The current effective thread count was fastest on this short probe. Keep it; broader workloads may differ.",
    };
  const paired = samples
    .filter((s) => s.threads === winner.threads)
    .every((s) => {
      const b = samples.find(
        (t) =>
          t.threads === baseline &&
          t.prompt === s.prompt &&
          t.round === s.round,
      )!;
      return s.tokens / s.decodeMs / (b.tokens / b.decodeMs) >= 1.05;
    });
  if (!paired)
    return {
      scores,
      recommendedThreads: null,
      reason:
        "The fastest aggregate result did not improve every paired sample by at least 5%. Keep the current settings and remeasure during a quieter period.",
    };
  return {
    scores,
    recommendedThreads: winner.threads,
    reason:
      "This thread count improved every paired sample by at least 5% with matching output text and token counts. Review before applying; the result is specific to this model and short workload.",
  };
}

export class CpuTuning {
  private controller: AbortController | null = null;
  private running: Promise<TuningReport> | null = null;
  constructor(private readonly ctx: Dependencies) {}
  async view() {
    const models = (await this.ctx.models.list())
      .filter(
        (m) =>
          m.enabled && m.kind === "chat" && !!m.sha256 && m.fileSize <= GiB,
      )
      .map((m) => ({ id: m.id, name: m.name }));
    return {
      running: !!this.running,
      models,
      result: await this.ctx.settings.get<TuningReport | null>(
        "resources.cpuTuning",
        null,
      ),
    };
  }
  async close() {
    this.controller?.abort();
    await this.running?.catch(() => {});
  }
  async run(
    tenantId: string,
    userId: string,
    modelId: string,
    signal: AbortSignal,
  ) {
    if (this.running)
      throw AppError.conflict("A CPU measurement is already running.");
    this.controller = new AbortController();
    const pending = this.execute(
      tenantId,
      userId,
      modelId,
      AbortSignal.any([
        signal,
        this.controller.signal,
        AbortSignal.timeout(120000),
      ]),
    );
    this.running = pending;
    try {
      return await pending;
    } finally {
      this.running = null;
      this.controller = null;
    }
  }
  private async execute(
    tenantId: string,
    userId: string,
    modelId: string,
    signal: AbortSignal,
  ) {
    await this.ctx.automation.authorize(tenantId, userId, "models.manage");
    signal.throwIfAborted();
    const id = newId("tune");
    if (!(await tryLease(this.ctx.db, LOCK, id, 240000)))
      throw AppError.conflict(
        "Another application instance is measuring CPU settings. Retry after it finishes.",
      );
    let release: (() => void) | undefined;
    try {
      const model = await this.ctx.models.require(modelId);
      if (!model.enabled || model.kind !== "chat" || model.fileSize > GiB)
        throw AppError.invalid(
          "Choose an enabled, verified chat model no larger than 1 GiB for the short CPU probe.",
        );
      const identity = await verifiedIdentity(model, signal);
      if (!identity)
        throw AppError.invalid(
          "Verify the model before measuring CPU settings.",
        );
      const current = await this.ctx.engine.resourceSettings();
      if (current.accelerator !== "cpu")
        throw AppError.invalid(
          "This probe measures CPU settings. Select CPU mode before running it.",
        );
      const budget = await this.ctx.engine.budget();
      if (budget.threads > 8)
        throw AppError.invalid(
          "The short probe supports up to eight configured threads. Review the thread limit in System Settings first.",
        );
      const candidates = [
        ...new Set([
          1,
          Math.max(1, Math.ceil(budget.threads / 2)),
          budget.threads,
        ]),
      ].sort((a, b) => a - b);
      if (candidates.length < 2)
        throw AppError.invalid(
          "At least two allowed CPU thread counts are needed for a comparison.",
        );
      const worker = this.ctx.models.workerModel(model);
      const plan = planWorker(
        worker,
        { ...budget, allowOversized: false },
        2048,
        1,
      );
      if (plan.estimateBytes > budget.ramBytes || plan.estimateBytes > 2 * GiB)
        throw AppError.unavailable(
          "The CPU probe does not fit the current memory budget. Choose a smaller model or retry when more memory is available.",
        );
      try {
        release = await this.ctx.engine.reserveExternal(plan.estimateBytes);
      } catch {
        throw AppError.unavailable(
          "There is not enough unreserved memory for a separate CPU probe. Existing workers remain unchanged.",
        );
      }
      const exe = await this.ctx.engine.runtime.serverPath("cpu");
      if (!exe)
        throw AppError.unavailable(
          "Install the CPU runtime before measuring settings.",
        );
      const report: TuningReport = {
        id,
        startedAt: nowIso(),
        finishedAt: "",
        status: "refused",
        error: null,
        settingsHash: resourceSettingsHash(current),
        hardwareHash: hardwareHash(),
        runtimeSha256: await sha256OfFile(exe, signal),
        modelId: model.id,
        modelName: model.name,
        modelSha256: identity.sha256,
        candidates,
        baselineThreads: budget.threads,
        reservedBytes: plan.estimateBytes,
        availableAtStart: os.freemem(),
        minimumAvailableBytes: os.freemem(),
        samples: [],
        scores: [],
        recommendedThreads: null,
        reason: "Measurements did not complete.",
      };
      try {
        await this.measure(worker, budget, exe, report, signal, () =>
          this.ctx.automation.authorize(tenantId, userId, "models.manage"),
        );
        signal.throwIfAborted();
        const finalIdentity = await verifiedIdentity(
          await this.ctx.models.require(modelId),
          signal,
        );
        if (
          finalIdentity?.sha256 !== report.modelSha256 ||
          (await sha256OfFile(exe, signal)) !== report.runtimeSha256
        )
          throw AppError.conflict(
            "The model or runtime changed during measurement.",
          );
        Object.assign(
          report,
          summarizeTuning(report.samples, candidates, budget.threads),
        );
        report.status = "measured";
      } catch (error) {
        report.error ??= signal.aborted
          ? "Measurement was cancelled or reached its two-minute limit."
          : (error as Error).message;
        report.recommendedThreads = null;
        report.reason = "The probe stopped without changing resource settings.";
      }
      report.finishedAt = nowIso();
      await this.ctx.automation.authorize(tenantId, userId, "models.manage");
      await this.ctx.db.transaction(async () => {
        await this.ctx.settings.set("resources.cpuTuning", report);
        await this.ctx.audit.record({
          actor: { type: "user", id: userId },
          tenantId,
          action: "settings.cpuTuning.measured",
          details: {
            runId: id,
            status: report.status,
            modelId,
            samples: report.samples.length,
          },
        });
      });
      return report;
    } finally {
      release?.();
      await releaseLease(this.ctx.db, LOCK, id);
    }
  }
  private async measure(
    model: WorkerModel,
    budget: ResourceBudget,
    exe: string,
    report: TuningReport,
    signal: AbortSignal,
    authorize: () => Promise<void>,
  ) {
    let threads = report.baselineThreads;
    const control = new AbortController();
    signal = AbortSignal.any([signal, control.signal]);
    const pool: WorkerPool = new WorkerPool({
      serverPath: async () => {
        signal.throwIfAborted();
        return exe;
      },
      runtimeDir: join(this.ctx.config.runtimeDir, "cpu-tuning"),
      log: this.ctx.log.child({ module: "cpu-tuning" }),
      budget: async () => {
        signal.throwIfAborted();
        return {
          ...budget,
          threads,
          chatSlots: 1,
          maxContext: 2048,
          allowOversized: false,
          maxQueue: 0,
          ramBytes: Math.min(
            report.reservedBytes,
            Math.max(0, os.freemem() + pool.usedBytes() - 1.5 * GiB),
          ),
        };
      },
    });
    let monitorTask: Promise<void> | null = null,
      peak = 0;
    let stopTimer: NodeJS.Timeout | undefined;
    const stop = () => {
      void pool.stopAll().catch(() => {});
      stopTimer ??= setInterval(() => void pool.stopAll().catch(() => {}), 100);
      stopTimer.unref();
    };
    signal.addEventListener("abort", stop, { once: true });
    const monitor = setInterval(() => {
      if (monitorTask) return;
      monitorTask = (async () => {
        report.minimumAvailableBytes = Math.min(
          report.minimumAvailableBytes,
          os.freemem(),
        );
        if (os.freemem() < 1.5 * GiB)
          throw new Error(
            "Available system memory fell below the ordinary reserve.",
          );
        await authorize();
        for (const worker of pool.status())
          if (worker.pid) {
            const measured = await processMemoryBytes(worker.pid);
            if (measured !== null) {
              peak = Math.max(peak, measured);
              if (measured > report.reservedBytes)
                throw new Error(
                  "The probe exceeded its reserved memory estimate.",
                );
            }
          }
      })()
        .catch((error) => {
          report.error = (error as Error).message;
          control.abort();
        })
        .finally(() => {
          monitorTask = null;
        });
    }, 250);
    try {
      await pool.start();
      for (const round of [0, 1])
        for (const count of round === 0
          ? report.candidates
          : [...report.candidates].reverse()) {
          signal.throwIfAborted();
          await authorize();
          threads = count;
          peak = 0;
          const lease = await pool.acquire(model, { signal });
          try {
            await complete(
              lease,
              {
                messages: [{ role: "user", content: "Say hello." }],
                maxTokens: 8,
                temperature: 0,
                seed: 42,
                enableThinking: false,
              },
              signal,
            );
            for (const [prompt, text] of TUNING_PROMPTS.entries()) {
              await authorize();
              const started = Date.now();
              const answer = await complete(
                lease,
                {
                  messages: [{ role: "user", content: text }],
                  maxTokens: 64,
                  temperature: 0,
                  seed: 42,
                  enableThinking: false,
                },
                signal,
              );
              const pid = pool.status()[0]?.pid;
              const measured = pid ? await processMemoryBytes(pid) : null;
              if (measured === null)
                throw AppError.unavailable(
                  "Probe process memory could not be measured on this host.",
                );
              peak = Math.max(peak, measured);
              if (peak > report.reservedBytes)
                throw AppError.unavailable(
                  "The probe exceeded its reserved memory estimate.",
                );
              report.samples.push({
                threads: count,
                round,
                prompt,
                tokens: answer.usage?.completion_tokens ?? 0,
                decodeMs: answer.timings?.predicted_ms ?? 0,
                wallMs: Date.now() - started,
                outputHash: digest(answer.content),
                output: answer.content,
                peakProcessBytes: peak || null,
              });
            }
          } finally {
            lease.release();
            await pool.unload(model.id);
          }
        }
    } finally {
      clearInterval(monitor);
      await monitorTask;
      await pool.stopAll();
      if (stopTimer) clearInterval(stopTimer);
      signal.removeEventListener("abort", stop);
    }
    signal.throwIfAborted();
  }
  /** Caller holds the resource-settings transaction lock and records the audit in that transaction. */
  async apply(runId: string, authorize: () => Promise<void>) {
    const report = await this.ctx.settings.get<TuningReport | null>(
      "resources.cpuTuning",
      null,
    );
    const current = await this.ctx.engine.resourceSettings();
    if (
      !report ||
      report.id !== runId ||
      report.status !== "measured" ||
      report.recommendedThreads === null
    )
      throw AppError.conflict(
        "No current measured recommendation is available.",
      );
    if (
      resourceSettingsHash(current) !== report.settingsHash ||
      hardwareHash() !== report.hardwareHash
    )
      throw AppError.conflict(
        "Hardware or resource settings changed. Measure again before applying.",
      );
    if (Date.now() - Date.parse(report.finishedAt) > 7 * 86400000)
      throw AppError.conflict(
        "This measurement is more than seven days old. Measure again.",
      );
    const signal = AbortSignal.timeout(60000),
      model = await this.ctx.models.require(report.modelId);
    const exe = await this.ctx.engine.runtime.serverPath("cpu");
    if (
      !model.enabled ||
      (await verifiedIdentity(model, signal))?.sha256 !== report.modelSha256 ||
      !exe ||
      (await sha256OfFile(exe, signal)) !== report.runtimeSha256
    )
      throw AppError.conflict(
        "The measured model or runtime changed. Measure again.",
      );
    if (!report.candidates.includes(report.recommendedThreads))
      throw AppError.conflict(
        "The recommendation is not a measured candidate.",
      );
    const next = { ...current, threads: report.recommendedThreads };
    if (next.threads === current.threads)
      throw AppError.conflict(
        "The measured thread count is already configured.",
      );
    await authorize();
    await this.ctx.settings.set("resources", next);
    await this.ctx.settings.set("resources.assistantRollback", {
      id: newId("configuration"),
      before: current,
      afterHash: resourceSettingsHash(next),
      appliedAt: nowIso(),
    });
    return { runId, threads: next.threads, previousThreads: current.threads };
  }
}
