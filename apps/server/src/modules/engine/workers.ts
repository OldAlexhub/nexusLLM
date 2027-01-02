import { execFile, spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import os from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { AppError, newId, type Logger } from "../shared";
import { randomToken } from "../security/crypto";
import { kvCacheBytes, type ModelFacts } from "./gguf";
import { recordEngineSystemInfo } from "./hardware";

export type WorkerKind = "chat" | "embedding";

export interface WorkerModel {
  id: string;
  baseModelId?: string;
  adapterPath?: string;
  deviceFit?: boolean;
  name: string;
  filePath: string;
  fileSize: number;
  sha256?: string | null;
  kind: WorkerKind;
  facts: ModelFacts | null;
}

export function evaluationWorker(
  worker: WorkerModel,
  limit?: number,
): WorkerModel {
  if (!limit) return worker;
  if (!worker.facts)
    throw AppError.invalid(
      "Model metadata is required to change context length.",
    );
  return {
    ...worker,
    id: worker.id + ":lab:" + limit,
    baseModelId: worker.baseModelId ?? worker.id,
    facts: {
      ...worker.facts,
      contextLength: Math.min(limit, worker.facts.contextLength ?? 4096),
    },
  };
}

export interface ResourceBudget {
  /** RAM Nexus LLM may use for all loaded models together. */
  ramBytes: number;
  hostReserveBytes?: number;
  cpuOnly?: boolean;
  /** Maximum capacity without temporary pressure from other processes. */
  ceilingBytes?: number;
  threads: number;
  idleUnloadMs: number;
  maxContext: number;
  chatSlots: number;
  maxQueue: number;
  /** Experimental: budget MoE models by active-expert bytes instead of full weights (relies on mmap paging). */
  allowOversized: boolean;
}

export interface WorkerPlan {
  ctxPerSlot: number;
  slots: number;
  threads: number;
  estimateBytes: number;
  weightBytes: number;
  kvBytes: number;
  overheadBytes: number;
  promptCacheBytes: number;
  oversized: boolean;
}

export interface WorkerStatus {
  workerModelId?: string;
  id: string;
  modelId: string;
  modelName: string;
  kind: WorkerKind;
  state: "starting" | "ready" | "stopping" | "failed";
  pid: number | null;
  port: number;
  ctxPerSlot: number;
  slots: number;
  threads: number;
  estimateBytes: number;
  inflight: number;
  queued: number;
  startedAt: number;
  lastUsedAt: number;
  loadMs: number | null;
  requests: number;
}

interface Waiter {
  interactive?: boolean;
  resolve: () => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

interface Worker {
  id: string;
  model: WorkerModel;
  plan: WorkerPlan;
  port: number;
  apiKey: string;
  proc: ChildProcess | null;
  state: WorkerStatus["state"];
  ready: Promise<void>;
  inflight: number;
  pending: number;
  queue: Waiter[];
  startedAt: number;
  lastUsedAt: number;
  loadMs: number | null;
  requests: number;
  tail: string[];
}

export interface WorkerLease {
  /** One-shot, explicitly selected development worker. Never a remote URL. */
  atlas?: { cap: number; policy: "decay" | "pipe" | "lru" };
  baseUrl: string;
  apiKey: string;
  workerId: string;
  ctxPerSlot: number;
  recordSuccess?(): void;
  release(): void;
}

const MB = 1024 * 1024;

export function hostReserveBytes(total = os.totalmem()): number {
  return Math.max(1536 * MB, Math.ceil(total * 0.15));
}

// Some CPU backends repack mapped weights into a second private buffer.
// Don't assume that buffer fits just because the original model does.
export function compactCpuLoad(
  model: WorkerModel,
  plan: WorkerPlan,
  budget: ResourceBudget,
  remaining: number,
  spoken: boolean,
): boolean {
  return (
    model.kind === "chat" &&
    !model.deviceFit &&
    (spoken ||
      (budget.cpuOnly === true &&
        plan.estimateBytes + plan.weightBytes > remaining))
  );
}

/** Conservative RAM estimate for a model at a context size: weights (mmap'd) + KV cache + compute buffers. */
export function planWorker(
  model: WorkerModel,
  budget: ResourceBudget,
  ctxPerSlot: number,
  slots: number,
): WorkerPlan {
  const f = model.facts;
  const fullWeights = f?.weightBytes ?? model.fileSize;
  const moe = !!(f?.expertBytes && f.expertBytes > 0 && f.activeBytesPerToken);
  // Oversized MoE: count the dense part plus 3x the active-expert share as the resident working set.
  const weightBytes =
    budget.allowOversized && moe
      ? Math.min(
          fullWeights,
          Math.round(
            (f!.activeBytesPerToken! - (fullWeights - f!.expertBytes)) * 3 +
              (fullWeights - f!.expertBytes),
          ),
        )
      : fullWeights;
  const kvBytes = f
    ? kvCacheBytes(f, ctxPerSlot * slots)
    : Math.round(ctxPerSlot * slots * 0.125 * MB);
  // Compute/output buffers. UNCALIBRATED ESTIMATE (grows with vocabulary and batch); to be replaced by values
  // measured in the E0 benchmark campaign (docs/BENCHMARKS.md).
  const vocab = f?.vocabSize ?? 64_000;
  const overheadBytes = Math.round(
    96 * MB +
      vocab * 512 * 4 * (model.kind === "embedding" ? 0 : 0.5) +
      kvBytes * 0.05,
  );
  // llama-server's host prompt cache defaults to 8 GiB; it must be an explicit, budgeted part of the plan.
  const promptCacheBytes =
    model.kind === "chat"
      ? Math.min(1024 * MB, Math.max(0, Math.floor(budget.ramBytes * 0.05)))
      : 0;
  return {
    ctxPerSlot,
    slots,
    threads: budget.threads,
    estimateBytes: weightBytes + kvBytes + overheadBytes + promptCacheBytes,
    weightBytes,
    kvBytes,
    overheadBytes,
    promptCacheBytes,
    oversized: weightBytes < fullWeights,
  };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", reject);
    srv.listen({ port: 0, host: "127.0.0.1", exclusive: true }, () => {
      const addr = srv.address();
      srv.close(() =>
        typeof addr === "object" && addr
          ? resolve(addr.port)
          : reject(new Error("no port")),
      );
    });
  });
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Image name of a process, used to avoid killing an unrelated process that reused a PID. */
function imageName(pid: number): Promise<string | null> {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      execFile(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { windowsHide: true },
        (err, out) => {
          if (err) return resolve(null);
          const m = out.match(/^"([^"]+)"/m);
          resolve(m ? m[1]!.toLowerCase() : null);
        },
      );
    } else {
      try {
        resolve(readFileSync(`/proc/${pid}/comm`, "utf8").trim().toLowerCase());
      } catch {
        resolve(null);
      }
    }
  });
}

/** Working-set memory of a process in bytes (Windows: tasklist "Mem Usage"; Linux: VmRSS). */
export function processMemoryBytes(pid: number): Promise<number | null> {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      execFile(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { windowsHide: true },
        (err, out) => {
          if (err) return resolve(null);
          const cols = out.trim().split(/","/);
          const mem = cols[4]?.replace(/[^0-9]/g, "");
          resolve(mem ? Number(mem) * 1024 : null);
        },
      );
    } else {
      try {
        const m = readFileSync(`/proc/${pid}/status`, "utf8").match(
          /VmRSS:\s+(\d+)\s+kB/,
        );
        resolve(m ? Number(m[1]) * 1024 : null);
      } catch {
        resolve(null);
      }
    }
  });
}

/**
 * Supervises native inference workers (llama-server processes). Loads models lazily within a RAM budget, evicts idle
 * workers least-recently-used first, queues requests per worker with backpressure, unloads idle workers, and reaps
 * workers orphaned by a crashed predecessor. Workers bind 127.0.0.1 on OS-assigned ports outside Nexus's 43000–43999
 * range and require a per-worker API key, so other local applications cannot use them.
 */
export class WorkerPool {
  lastVerifiedInference: {
    at: string;
    modelId: string;
    modelName: string;
    workerId: string;
  } | null = null;
  private loading: Promise<void> = Promise.resolve();
  private readonly workers = new Map<string, Worker>();
  private timer: NodeJS.Timeout | null = null;
  private readonly registryDir: string;

  constructor(
    private readonly opts: {
      serverPath: () => Promise<string | null>;
      runtimeDir: string;
      log: Logger;
      budget: () => Promise<ResourceBudget>;
      /** Extra args per model (e.g. LoRA adapters), Phase 6. */
      extraArgs?: (model: WorkerModel) => string[];
    },
  ) {
    this.registryDir = join(opts.runtimeDir, "workers");
    mkdirSync(this.registryDir, { recursive: true });
  }

  async start(): Promise<void> {
    await this.reapOrphans();
    this.timer = setInterval(() => {
      if (this.workers.size)
        void this.unloadIdle().catch(() =>
          this.opts.log.warn("idle worker cleanup failed"),
        );
    }, 10_000);
    this.timer.unref();
  }

  private key(modelId: string, kind: WorkerKind, sha256?: string | null) {
    return `${kind}:${modelId}${sha256 ? `:${sha256}` : ""}`;
  }

  usedBytes(exceptKey?: string): number {
    let total = 0;
    for (const [k, w] of this.workers)
      if (k !== exceptKey && w.state !== "failed")
        total += w.plan.estimateBytes;
    return total;
  }

  readyBytes(): number {
    let total = 0;
    for (const w of this.workers.values())
      if (w.state === "ready") total += w.plan.estimateBytes;
    return total;
  }

  // On a cold voice turn leave space for the speech worker. Do not evict an
  // existing worker just to change its context or reduce the OS reserve.
  private async loadBudget(spoken: boolean) {
    const budget = await this.opts.budget();
    if (!spoken) return budget;
    return {
      ...budget,
      maxContext: Math.min(budget.maxContext, 4096),
      chatSlots: 1,
    };
  }

  /** What loading this model would need, without loading it. */
  async preview(
    model: WorkerModel,
    spoken = false,
  ): Promise<{
    plan: WorkerPlan | null;
    fits: boolean;
    reason: string | null;
  }> {
    const budget = await this.loadBudget(spoken);
    const plan = this.choosePlan(model, budget, budget.ramBytes);
    if (!plan) {
      const min = planWorker(model, budget, 2048, 1);
      return {
        plan: min,
        fits: false,
        reason: `This model needs about ${(min.estimateBytes / 1024 ** 3).toFixed(1)} GB; the AI memory budget is ${(budget.ramBytes / 1024 ** 3).toFixed(1)} GB.`,
      };
    }
    return { plan, fits: true, reason: null };
  }

  private choosePlan(
    model: WorkerModel,
    budget: ResourceBudget,
    available: number,
  ): WorkerPlan | null {
    const slots = model.kind === "chat" ? Math.max(1, budget.chatSlots) : 2;
    const native = model.facts?.contextLength ?? 4096;
    let ctx = Math.min(
      native,
      model.kind === "embedding" ? Math.min(native, 8192) : budget.maxContext,
    );
    for (; ctx >= Math.min(2048, native); ctx = Math.floor(ctx / 2)) {
      const plan = planWorker(model, budget, ctx, slots);
      if (plan.estimateBytes <= available) return plan;
      if (ctx <= 2048) break;
    }
    if (slots > 1) {
      const plan = planWorker(model, budget, Math.min(2048, native), 1);
      if (plan.estimateBytes <= available) return plan;
    }
    return null;
  }

  async acquire(
    model: WorkerModel,
    opts: {
      signal?: AbortSignal;
      queueTimeoutMs?: number;
      interactive?: boolean;
      spoken?: boolean;
    } = {},
  ): Promise<WorkerLease> {
    if (
      ["test", "development"].includes(process.env.NODE_ENV ?? "") &&
      process.platform === "win32" && process.env.NXLLM_ATLAS_ENABLED === "1" &&
      process.env.NXLLM_ATLAS_MODEL_ID === model.id && model.kind === "chat" &&
      !model.adapterPath && !model.baseModelId && !opts.spoken &&
      model.sha256 === "8c310f1435a1222338fd2d3d974975be9cd908180b644bab0c2a94da1ac32f3f"
    ) {
      if (opts.signal?.aborted) throw AppError.invalid("Request cancelled.");
      const budget = await this.loadBudget(false);
      const mode = process.env.NXLLM_ATLAS_MODE ?? "decay";
      const cap = Number(process.env.NXLLM_ATLAS_MIB ?? 256);
      if (![256,512,1024].includes(cap) || !["pipe","lru","decay","auto"].includes(mode))
        throw AppError.invalid("Invalid ATLAS settings.");
      if (budget.ramBytes < (cap + 950) * MB || budget.maxContext < 2048 || budget.threads < 4)
        throw AppError.unavailable("ATLAS requires four threads and more headroom.");
      return {
        atlas: { cap, policy: mode === "lru" ? "lru" : mode === "pipe" ? "pipe" : "decay" },
        ctxPerSlot: 2048, workerId: "atlas-" + model.id, baseUrl: "", apiKey: "", release() {},
      };
    }
    const k = this.key(model.id, model.kind, model.sha256);
    // Wait outside the spawn lock only when transient host pressure is the
    // limiting factor. Already loaded workers and permanent limits stay fast.
    if (model.kind === "chat" && !this.workers.has(k)) {
      const deadline = Date.now() + Math.min(6000, opts.queueTimeoutMs ?? 6000);
      while (!this.workers.has(k) && Date.now() < deadline) {
        if (opts.signal?.aborted) throw AppError.invalid("Request cancelled.");
        const b = await this.loadBudget(!!opts.spoken);
        if (
          b.ceilingBytes == null ||
          b.ceilingBytes <= b.ramBytes ||
          this.choosePlan(model, b, b.ramBytes) ||
          !this.choosePlan(model, b, b.ceilingBytes)
        )
          break;
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(500, deadline - Date.now())),
        );
      }
      if (opts.signal?.aborted) throw AppError.invalid("Request cancelled.");
    }
    let unlock!: () => void;
    const previous = this.loading;
    this.loading = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    let w: Worker;
    try {
      const existing = this.workers.get(k);
      w =
        existing && existing.state !== "failed" && existing.state !== "stopping"
          ? existing
          : await this.spawnWorker(model, !!opts.spoken);
      w.pending++;
    } finally {
      unlock();
    }
    try {
      await w.ready;
      await this.takeSlot(
        w,
        opts.queueTimeoutMs ?? 120_000,
        opts.signal,
        opts.interactive,
      );
    } finally {
      w.pending--;
    }
    w.requests++;
    w.lastUsedAt = Date.now();
    let released = false;
    const worker = w;
    return {
      baseUrl: `http://127.0.0.1:${w.port}`,
      apiKey: w.apiKey,
      workerId: w.id,
      ctxPerSlot: w.plan.ctxPerSlot,
      recordSuccess: () => {
        this.lastVerifiedInference = {
          at: new Date().toISOString(),
          modelId: model.id,
          modelName: model.name,
          workerId: w.id,
        };
      },
      release: () => {
        if (released) return;
        released = true;
        worker.inflight--;
        worker.lastUsedAt = Date.now();
        const next = worker.queue.shift();
        if (next) {
          clearTimeout(next.timer);
          next.resolve();
        }
      },
    };
  }

  private async takeSlot(
    w: Worker,
    timeoutMs: number,
    signal?: AbortSignal,
    interactive = false,
  ): Promise<void> {
    if (signal?.aborted)
      throw new AppError("invalid_request", "Request cancelled.");
    if (w.inflight < w.plan.slots && w.queue.length === 0) {
      w.inflight++;
      return;
    }
    const budget = await this.opts.budget();
    if (w.queue.length >= budget.maxQueue) {
      return Promise.reject(
        new AppError(
          "rate_limited",
          "The AI engine is busy. Please retry in a moment.",
          { retryAfterSeconds: 5 },
        ),
      );
    }
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        interactive,
        resolve: () => {
          signal?.removeEventListener("abort", onAbort);
          w.inflight++;
          resolve();
        },
        reject,
        timer: setTimeout(() => {
          w.queue = w.queue.filter((q) => q !== waiter);
          reject(
            new AppError(
              "rate_limited",
              "The request waited too long for the AI engine.",
              { retryAfterSeconds: 10 },
            ),
          );
        }, timeoutMs),
      };
      const onAbort = () => {
        clearTimeout(waiter.timer);
        w.queue = w.queue.filter((q) => q !== waiter);
        reject(new AppError("invalid_request", "Request cancelled."));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const firstBackground = w.queue.findIndex((q) => !q.interactive);
      if (interactive && firstBackground >= 0)
        w.queue.splice(firstBackground, 0, waiter);
      else w.queue.push(waiter);
    });
  }

  private async spawnWorker(
    model: WorkerModel,
    spoken = false,
  ): Promise<Worker> {
    const exe = await this.opts.serverPath();
    if (!exe)
      throw AppError.unavailable(
        "The inference engine isn't installed yet.",
        "Open Model Manager and install the engine.",
      );
    if (!existsSync(model.filePath))
      throw AppError.unavailable(
        `The model file for ${model.name} is missing.`,
        "Reinstall the model in Model Manager.",
      );
    let budget = await this.loadBudget(spoken);
    const k = this.key(model.id, model.kind, model.sha256);

    // Make room: evict idle workers (LRU) until the model fits.
    let plan = this.choosePlan(
      model,
      budget,
      budget.ramBytes - this.usedBytes(k),
    );
    const idle = [...this.workers.entries()]
      .filter(
        ([key, w]) =>
          key !== k &&
          w.inflight === 0 &&
          w.pending === 0 &&
          w.queue.length === 0 &&
          w.state === "ready",
      )
      .sort((a, b) => a[1].lastUsedAt - b[1].lastUsedAt);
    while (!plan && idle.length) {
      const [victimKey] = idle.shift()!;
      this.opts.log.info("unloading model to make room", {
        victim: victimKey,
        for: k,
      });
      await this.stopWorker(victimKey);
      // Do not assume the victim actually returned its entire estimate.
      budget = await this.loadBudget(spoken);
      plan = this.choosePlan(
        model,
        budget,
        budget.ramBytes - this.usedBytes(k),
      );
    }
    if (!plan) {
      const need = planWorker(model, budget, 2048, 1).estimateBytes;
      const busy = this.usedBytes(k) > 0;
      throw new AppError(
        busy ? "unavailable" : "insufficient_resources",
        busy
          ? "Other models are busy and memory is fully used. Please retry shortly."
          : `${model.name} needs about ${(need / 1024 ** 3).toFixed(1)} GB of memory, more than the ${(budget.ramBytes / 1024 ** 3).toFixed(1)} GB AI budget.`,
        {
          nextStep: busy
            ? "Retry in a minute."
            : "Choose a smaller model or raise the memory budget in System Settings.",
          retryAfterSeconds: busy ? 15 : 0,
        },
      );
    }

    const port = await freePort();
    const apiKey = randomToken(24);
    const keyFile = join(this.registryDir, `${newId("k")}.key`);
    writeFileSync(keyFile, `${apiKey}\n`, { mode: 0o600 });
    const args = [
      "-m",
      model.filePath,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--api-key-file",
      keyFile,
      "-c",
      String(plan.ctxPerSlot * plan.slots),
      "-np",
      String(plan.slots),
      "-t",
      String(plan.threads),
      "-tb",
      String(plan.threads),
      "--no-webui",
      "--metrics",
      ...(compactCpuLoad(
        model,
        plan,
        budget,
        budget.ramBytes - this.usedBytes(k),
        spoken,
      )
        ? ["--no-repack", "-ub", "128"]
        : []),
      // Explicit, so behaviour doesn't change with upstream defaults: mmap'd weights, budgeted prompt cache.
      "--load-mode",
      "mmap",
      "--cache-ram",
      String(Math.round(plan.promptCacheBytes / MB)),
      ...(model.kind === "embedding"
        ? [
            "--embeddings",
            "-b",
            String(plan.ctxPerSlot),
            "-ub",
            String(plan.ctxPerSlot),
          ]
        : []),
      // Use the bundled GPU runtime's own VRAM probe. Keep the admitted context fixed.
      ...(model.deviceFit
        ? [
            "--fit",
            "on",
            "--fit-target",
            "1024",
            "--fit-ctx",
            String(plan.ctxPerSlot * plan.slots),
          ]
        : []),
      ...(this.opts.extraArgs?.(model) ?? []),
      ...(model.adapterPath ? ["--lora", model.adapterPath] : []),
    ];

    const w: Worker = {
      id: newId("wrk"),
      model,
      plan,
      port,
      apiKey,
      proc: null,
      state: "starting",
      ready: Promise.resolve(),
      inflight: 0,
      pending: 0,
      queue: [],
      startedAt: Date.now(),
      lastUsedAt: Date.now(),
      loadMs: null,
      requests: 0,
      tail: [],
    };
    this.workers.set(k, w);
    this.opts.log.info("loading model", {
      model: model.name,
      kind: model.kind,
      ctx: plan.ctxPerSlot,
      slots: plan.slots,
      threads: plan.threads,
      estimateMb: Math.round(plan.estimateBytes / MB),
      oversized: plan.oversized,
    });

    w.ready = new Promise<void>((resolve, reject) => {
      const proc = spawn(exe, args, {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      w.proc = proc;
      const onLine = (line: string) => {
        recordEngineSystemInfo(line);
        w.tail.push(line);
        if (w.tail.length > 60) w.tail.shift();
      };
      if (proc.stdout)
        createInterface({ input: proc.stdout }).on("line", onLine);
      if (proc.stderr)
        createInterface({ input: proc.stderr }).on("line", onLine);
      let settled = false;
      const fail = (msg: string) => {
        if (settled) return;
        settled = true;
        w.state = "failed";
        rmSync(keyFile, { force: true });
        this.opts.log.warn("model failed to load", {
          model: model.name,
          reason: msg,
          tail: w.tail.slice(-8).join(" | ").slice(-800),
        });
        reject(
          new AppError(
            "unavailable",
            `${model.name} could not be loaded: ${msg}`,
            {
              nextStep:
                "Check System Settings › Diagnostics for the engine log.",
            },
          ),
        );
      };
      proc.on("error", (e) => fail(e.message));
      proc.on("exit", (code) => {
        this.writeRegistry();
        if (!settled) fail(`the engine exited (code ${code ?? "unknown"})`);
        else if (w.state !== "stopping") {
          w.state = "failed";
          this.opts.log.warn("inference worker stopped unexpectedly", {
            model: model.name,
            code,
          });
          for (const q of w.queue.splice(0))
            (clearTimeout(q.timer),
              q.reject(
                AppError.unavailable(
                  "The AI engine stopped unexpectedly. Please retry.",
                ),
              ));
        }
      });
      this.writeRegistry();
      const deadline =
        Date.now() + 60_000 + (model.fileSize / 1024 ** 3) * 15_000;
      const poll = async () => {
        if (settled) return;
        if (Date.now() > deadline) {
          proc.kill();
          return fail("loading timed out");
        }
        try {
          const r = await fetch(`http://127.0.0.1:${port}/health`, {
            signal: AbortSignal.timeout(2000),
          });
          if (r.ok) {
            settled = true;
            w.state = "ready";
            w.loadMs = Date.now() - w.startedAt;
            rmSync(keyFile, { force: true }); // read once at startup; don't leave it on disk
            this.opts.log.info("model ready", {
              model: model.name,
              loadMs: w.loadMs,
              port,
            });
            return resolve();
          }
        } catch {
          /* not listening yet */
        }
        setTimeout(() => void poll(), 250);
      };
      setTimeout(() => void poll(), 200);
    });
    w.ready.catch(() => this.workers.get(k) === w && this.workers.delete(k));
    return w;
  }

  private async stopWorker(key: string): Promise<void> {
    const w = this.workers.get(key);
    if (!w) return;
    w.state = "stopping";
    for (const q of w.queue.splice(0))
      (clearTimeout(q.timer),
        q.reject(
          AppError.unavailable("The model was unloaded. Please retry."),
        ));
    const proc = w.proc;
    this.workers.delete(key);
    if (proc && proc.exitCode === null) {
      const exited = new Promise<void>((r) => proc.once("exit", () => r()));
      proc.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      if (proc.exitCode === null) proc.kill("SIGKILL");
    }
    this.writeRegistry();
  }

  async unload(modelId: string): Promise<void> {
    for (const [key, worker] of [...this.workers])
      if (worker.model.id === modelId || worker.model.baseModelId === modelId)
        await this.stopWorker(key);
  }

  async unloadIdle(now = Date.now()): Promise<void> {
    const { idleUnloadMs } = await this.opts.budget();
    // Enter pressure cleanup below 12.5% free and aim for 15%. Check actual
    // available RAM after each exit. Give rapid follow-up calls a short grace.
    const total = os.totalmem();
    const pressure = os.freemem() < Math.max(1536 * MB, total / 8);
    await this.trimIdleUntil(
      async () => false,
      (w) => {
        const age = now - w.lastUsedAt;
        const expired = age > idleUnloadMs;
        if (
          !expired &&
          (!pressure || age < 10_000 || os.freemem() >= hostReserveBytes(total))
        )
          return false;
        this.opts.log.info("unloading idle model", {
          model: w.model.name,
          reason: expired ? "idle timeout" : "memory pressure",
          idleSeconds: Math.round(age / 1000),
        });
        return true;
      },
    );
  }

  /** Serialize with admission; reclaim only unused workers, never active/queued acquisitions. */
  async trimIdleUntil(
    fits: () => Promise<boolean>,
    eligible: (worker: Worker) => boolean = () => true,
  ): Promise<boolean> {
    let unlock!: () => void;
    const previous = this.loading;
    this.loading = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    try {
      if (await fits()) return true;
      const candidates = [...this.workers.entries()].sort(
        (a, b) => a[1].lastUsedAt - b[1].lastUsedAt,
      );
      for (const [key, worker] of candidates) {
        if (
          worker.state !== "ready" ||
          worker.inflight ||
          worker.pending ||
          worker.queue.length ||
          !eligible(worker)
        )
          continue;
        await this.stopWorker(key);
        if (await fits()) return true;
      }
      return false;
    } finally {
      unlock();
    }
  }

  async stopAll(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await Promise.all(
      [...this.workers.keys()].map(async (k) => await this.stopWorker(k)),
    );
  }

  status(internal = false): WorkerStatus[] {
    return [...this.workers.values()].map((w) => ({
      id: w.id,
      ...(internal ? { workerModelId: w.model.id } : {}),
      modelId: w.model.baseModelId ?? w.model.id,
      modelName: w.model.name,
      kind: w.model.kind,
      state: w.state,
      pid: w.proc?.pid ?? null,
      port: w.port,
      ctxPerSlot: w.plan.ctxPerSlot,
      slots: w.plan.slots,
      threads: w.plan.threads,
      estimateBytes: w.plan.estimateBytes,
      inflight: w.inflight,
      queued: w.queue.length,
      startedAt: w.startedAt,
      lastUsedAt: w.lastUsedAt,
      loadMs: w.loadMs,
      requests: w.requests,
    }));
  }

  engineLog(modelId: string): string[] {
    for (const w of this.workers.values())
      if (w.model.id === modelId) return [...w.tail];
    return [];
  }

  // ------------------------------------------------------------------ orphan handling

  private writeRegistry(): void {
    const entries = [...this.workers.values()]
      .filter((w) => w.proc?.pid && w.proc.exitCode === null)
      .map((w) => ({ pid: w.proc!.pid, port: w.port, model: w.model.id }));
    const file = join(this.registryDir, `${process.pid}.json`);
    try {
      if (entries.length)
        writeFileSync(
          file,
          JSON.stringify({ ownerPid: process.pid, workers: entries }),
        );
      else rmSync(file, { force: true });
    } catch {
      /* best effort */
    }
  }

  /** Kills workers whose owning Nexus LLM process no longer exists (crash leftovers). Never touches live owners. */
  async reapOrphans(): Promise<number> {
    let killed = 0;
    for (const name of readdirSync(this.registryDir)) {
      const path = join(this.registryDir, name);
      if (name.endsWith(".key")) {
        rmSync(path, { force: true });
        continue;
      }
      if (!name.endsWith(".json")) continue;
      let reg: { ownerPid: number; workers: { pid: number }[] };
      try {
        reg = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        rmSync(path, { force: true });
        continue;
      }
      if (reg.ownerPid === process.pid || pidAlive(reg.ownerPid)) continue;
      for (const { pid } of reg.workers) {
        if (!pidAlive(pid)) continue;
        const img = await imageName(pid);
        if (img && img.startsWith("llama-server")) {
          try {
            process.kill(pid);
            killed++;
          } catch {
            /* gone */
          }
        }
      }
      rmSync(path, { force: true });
    }
    if (killed)
      this.opts.log.warn(
        "stopped inference workers left behind by an earlier crash",
        { count: killed },
      );
    return killed;
  }
}
