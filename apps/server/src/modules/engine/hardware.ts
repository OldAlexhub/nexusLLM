import { statfsSync } from "node:fs";
import os from "node:os";

export interface HardwareSnapshot {
  platform: NodeJS.Platform;
  arch: string;
  cpuModel: string;
  logicalCpus: number;
  totalMemoryBytes: number;
  /** OS-reported available memory (on Windows: free + standby that can be reclaimed). */
  availableMemoryBytes: number;
  loadAverage: number[] | null;
  /** CPU instruction-set flags reported by the inference engine on its first start (e.g. AVX2 = 1). */
  cpuFeatures: Record<string, boolean>;
}

let reportedFeatures: Record<string, boolean> = {};

/** Parses llama.cpp's "system_info" line: "CPU : SSE3 = 1 | AVX2 = 1 | ..." */
export function recordEngineSystemInfo(line: string): void {
  if (!/system_info|CPU\s*:/.test(line)) return;
  const found: Record<string, boolean> = {};
  for (const m of line.matchAll(/\b([A-Z0-9_]{3,16})\s*=\s*([01])\b/g)) found[m[1]!] = m[2] === "1";
  if (Object.keys(found).length >= 2) reportedFeatures = { ...reportedFeatures, ...found };
}

export function hardwareSnapshot(): HardwareSnapshot {
  const cpus = os.cpus();
  return {
    platform: process.platform,
    arch: process.arch,
    cpuModel: cpus[0]?.model.trim() ?? "Unknown CPU",
    logicalCpus: os.availableParallelism(),
    totalMemoryBytes: os.totalmem(),
    availableMemoryBytes: os.freemem(),
    loadAverage: process.platform === "win32" ? null : os.loadavg(),
    cpuFeatures: { ...reportedFeatures },
  };
}

export function diskSpace(dir: string): { freeBytes: number; totalBytes: number } | null {
  try {
    const s = statfsSync(dir);
    return { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) };
  } catch {
    return null;
  }
}

/** Process CPU usage sampler (percentage of one machine, 0-100). */
export class CpuSampler {
  private last = { usage: process.cpuUsage(), at: process.hrtime.bigint() };

  sample(): number {
    const usage = process.cpuUsage();
    const at = process.hrtime.bigint();
    const micros = usage.user - this.last.usage.user + (usage.system - this.last.usage.system);
    const elapsed = Number(at - this.last.at) / 1000;
    this.last = { usage, at };
    return elapsed > 0 ? Math.min(100, (micros / elapsed / os.availableParallelism()) * 100) : 0;
  }
}
