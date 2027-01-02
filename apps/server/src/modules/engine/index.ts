import os from "node:os";
import type { AppConfig } from "../../config";
import type { Logger } from "../shared";
import type { Settings } from "../tenancy";
import { hardwareSnapshot } from "./hardware";
import { EngineRuntime, type Accelerator } from "./runtime";
import { hostReserveBytes, WorkerPool, type ResourceBudget } from "./workers";

export * from "./gguf";
export * from "./hardware";
export * from "./runtime";
export * from "./workers";
export * from "./download";

export interface ResourceSettings {
  ramBudgetMb: number | null;
  threads: number | null;
  idleUnloadMinutes: number | null;
  maxContext: number;
  chatSlots: number;
  allowOversized: boolean;
  accelerator: Accelerator;
}

export const DEFAULT_RESOURCE_SETTINGS: ResourceSettings = {
  ramBudgetMb: null,
  threads: null,
  idleUnloadMinutes: null,
  maxContext: 8192,
  chatSlots: 2,
  allowOversized: false,
  accelerator: "cpu",
};

/**
 * Nexus Engine facade: native runtime + worker pool + the resource budget that protects other Nexus applications.
 * The automatic RAM budget is at most half of physical memory and never more than what is currently available
 * (plus resident workers) minus the shared host reserve.
 */
export class Engine {
  readonly runtime: EngineRuntime;
  readonly pool: WorkerPool;
  private externalReserved = 0;

  constructor(
    private readonly config: AppConfig,
    private readonly settings: Settings,
    log: Logger,
  ) {
    this.runtime = new EngineRuntime(
      config.runtimeDir,
      log.child({ module: "engine" }),
    );
    this.pool = new WorkerPool({
      serverPath: async () =>
        this.runtime.serverPath((await this.resourceSettings()).accelerator),
      runtimeDir: config.runtimeDir,
      log: log.child({ module: "workers" }),
      budget: async () => await this.budget(),
    });
  }

  async resourceSettings(): Promise<ResourceSettings> {
    return {
      ...DEFAULT_RESOURCE_SETTINGS,
      ...(await this.settings.get<Partial<ResourceSettings>>("resources", {})),
    };
  }

  async budget(): Promise<ResourceBudget & { capacityBytes: number }> {
    const s = await this.resourceSettings();
    const total = os.totalmem();
    // A second request can arrive while the first model is still loading.
    // Its plan already counts against usedBytes, but the RAM may still be free.
    const held = this.pool ? this.pool.readyBytes() : 0;
    const reserve = hostReserveBytes(total);
    const available = Math.max(0, os.freemem() + held - reserve);
    const auto = Math.min(total * 0.5, available);
    const configured = s.ramBudgetMb ?? this.config.limits.ramBudgetMb;
    const capacityBytes = Math.floor(
      configured ? Math.min(configured * 1024 * 1024, available) : auto,
    );
    const logical = os.availableParallelism();
    const threads = Math.max(
      1,
      Math.min(
        logical,
        s.threads ??
          this.config.limits.maxThreads ??
          Math.max(1, Math.floor(logical / 2)),
      ),
    );
    return {
      capacityBytes,
      hostReserveBytes: reserve,
      cpuOnly: s.accelerator === "cpu",
      ceilingBytes: Math.max(
        0,
        Math.min(
          total - reserve,
          configured ? configured * 1024 * 1024 : total * 0.5,
        ) - this.externalReserved,
      ),
      ramBytes: Math.max(0, capacityBytes - this.externalReserved),
      threads,
      idleUnloadMs:
        (s.idleUnloadMinutes ?? this.config.limits.idleUnloadMinutes) * 60_000,
      maxContext: Math.max(2048, Math.min(131_072, s.maxContext)),
      chatSlots: Math.max(1, Math.min(8, s.chatSlots)),
      maxQueue: 16,
      allowOversized: s.allowOversized,
    };
  }
  async reserveExternal(
    bytes: number,
    retainWarm?: AbortSignal,
  ): Promise<() => void> {
    if (!Number.isSafeInteger(bytes) || bytes <= 0)
      throw new Error("Invalid background memory reservation.");
    // A speech burst can overlap garbage collection or another native worker.
    // Wait briefly without holding a reservation before evicting a warm model.
    if (retainWarm && this.pool.usedBytes()) {
      for (let n = 0; n < 8; n++) {
        retainWarm.throwIfAborted();
        const budget = await this.budget();
        if (
          this.pool.usedBytes() + bytes <= budget.ramBytes &&
          os.freemem() >= bytes + hostReserveBytes()
        )
          break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      retainWarm.throwIfAborted();
    }
    this.externalReserved += bytes;
    try {
      const fits = await this.pool.trimIdleUntil(async () => {
        const budget = await this.budget();
        return (
          this.pool.usedBytes() + this.externalReserved <=
            budget.capacityBytes && os.freemem() >= bytes + hostReserveBytes()
        );
      });
      if (!fits)
        throw new Error(
          "The background task and loaded models do not fit the current memory budget. Unload an idle model or review resource settings before retrying.",
        );
    } catch (error) {
      this.externalReserved -= bytes;
      throw error;
    }
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.externalReserved -= bytes;
      }
    };
  }

  async status() {
    const b = await this.budget();
    return {
      engine: this.runtime.describe(),
      variants: this.runtime.variants(),
      installing: this.runtime.busy,
      budget: {
        ...b,
        usedBytes: this.pool.usedBytes(),
        trainingReservedBytes: this.externalReserved,
        externalReservedBytes: this.externalReserved,
      },
      workers: this.pool.status(),
      hardware: hardwareSnapshot(),
    };
  }
}
