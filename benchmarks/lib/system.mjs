// System probing, preflight and resource watchdog for benchmarks. Read-only: never flushes caches, changes the
// pagefile or touches other processes. Linux support reads /proc; Windows uses a perf-counter sampler.
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, statfsSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const GB = 1024 ** 3;

/** Read-only provenance: an external HDD must not silently be described as an SSD experiment. */
export function storageInfo(file) {
  if (process.platform !== "win32") return { status: "unavailable", reason: "Storage probe currently supports Windows" };
  try {
    return JSON.parse(execFileSync("powershell", ["-NoProfile", "-File", join(here, "storage-windows.ps1"), "-TargetPath", file], {
      encoding: "utf8", windowsHide: true, timeout: 15000, stdio: ["ignore", "pipe", "pipe"],
    }));
  } catch {
    return { status: "unavailable", reason: "Storage identity could not be read" };
  }
}

export function environment(extra = {}) {
  const cpus = os.cpus();
  const env = {
    // Hostname is hashed: result files may be published.
    hostId: createHash("sha256").update(os.hostname()).digest("hex").slice(0, 12),
    platform: `${process.platform} ${os.release()}`,
    arch: process.arch,
    cpu: cpus[0]?.model.trim(),
    logicalCpus: os.availableParallelism(),
    totalMemoryBytes: os.totalmem(),
    node: process.version,
    at: new Date().toISOString(),
    ...extra,
  };
  if (process.platform === "win32") {
    try {
      env.osCaption = execFileSync("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_OperatingSystem).Caption + ' ' + (Get-CimInstance Win32_OperatingSystem).BuildNumber"], { encoding: "utf8" }).trim();
      env.cpuCores = Number(execFileSync("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum"], { encoding: "utf8" }).trim());
      env.powerScheme = execFileSync("powercfg", ["/getactivescheme"], { encoding: "utf8" }).trim();
    } catch {
      /* optional */
    }
  }
  return env;
}

/** One-shot snapshot of machine-wide memory (bytes). */
export function memorySnapshot() {
  if (process.platform === "linux") {
    const m = Object.fromEntries(readFileSync("/proc/meminfo", "utf8").split("\n").filter(Boolean).map((l) => {
      const [k, v] = l.split(":");
      return [k.trim(), Number.parseInt(v, 10) * 1024];
    }));
    return { availableBytes: m.MemAvailable, totalBytes: m.MemTotal, cacheBytes: m.Cached, swapUsedBytes: m.SwapTotal - m.SwapFree };
  }
  const out = execFileSync("powershell", ["-NoProfile", "-Command", "$m=Get-CimInstance Win32_PerfRawData_PerfOS_Memory; $o=Get-CimInstance Win32_OperatingSystem; '{0} {1} {2}' -f $m.AvailableBytes, ($o.TotalVisibleMemorySize*1024), $m.CacheBytes"], { encoding: "utf8" }).trim().split(/\s+/).map(Number);
  return { availableBytes: out[0], totalBytes: out[1], cacheBytes: out[2], swapUsedBytes: null };
}

export function cpuBusyPercent(sampleMs = 2000) {
  if (process.platform === "win32") {
    const v = execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Counter '\\Processor(_Total)\\% Processor Time' -SampleInterval ${Math.max(1, Math.round(sampleMs / 1000))} -MaxSamples 2 | Select-Object -ExpandProperty CounterSamples | Measure-Object -Property CookedValue -Average).Average`], { encoding: "utf8" });
    return Number(v.trim());
  }
  const read = () => readFileSync("/proc/stat", "utf8").split("\n")[0].split(/\s+/).slice(1).map(Number);
  const a = read();
  execFileSync("sleep", [String(sampleMs / 1000)]);
  const b = read();
  const idle = b[3] + b[4] - (a[3] + a[4]);
  const total = b.reduce((s, x) => s + x, 0) - a.reduce((s, x) => s + x, 0);
  return total > 0 ? (1 - idle / total) * 100 : 0;
}

/**
 * Refuses to start a run that could disturb other services or produce meaningless numbers.
 * requiredBytes: memory the run is expected to need beyond what is already used.
 */
export function preflight({ requiredBytes, reserveBytes = 4 * GB, maxCpuBusy = 20, diskPath = ".", minDiskBytes = 2 * GB }) {
  const mem = memorySnapshot();
  const cpu = cpuBusyPercent();
  const disk = (() => {
    try {
      const s = statfsSync(diskPath);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      return null;
    }
  })();
  const problems = [];
  if (!Number.isFinite(mem.availableBytes) || !Number.isFinite(cpu) || !Number.isFinite(requiredBytes) || requiredBytes < 0 || !Number.isFinite(reserveBytes) || reserveBytes < 0) problems.push("invalid or unavailable preflight measurements/budget");
  if (mem.availableBytes < requiredBytes + reserveBytes)
    problems.push(`available memory ${(mem.availableBytes / GB).toFixed(1)} GB < required ${(requiredBytes / GB).toFixed(1)} GB + reserve ${(reserveBytes / GB).toFixed(1)} GB`);
  if (cpu > maxCpuBusy) problems.push(`CPU is ${cpu.toFixed(0)}% busy (limit ${maxCpuBusy}%); results would be noisy and other services would slow down`);
  if (disk !== null && disk < minDiskBytes) problems.push(`free disk ${(disk / GB).toFixed(1)} GB < ${(minDiskBytes / GB).toFixed(1)} GB`);
  return { ok: problems.length === 0, problems, memory: mem, cpuBusyPercent: cpu, diskFreeBytes: disk };
}

/**
 * Samples system + target-process metrics while a run executes, and aborts the run (via onAbort) if machine-wide
 * available memory falls below the floor. Returns a stop() that resolves to the samples.
 */
export function startSampler({ pid, intervalMs = 1000, abortBelowAvailableBytes = 1.5 * GB, onAbort }) {
  const samples = [];
  let proc = null;
  let linuxTimer = null;
  const check = (s) => {
    samples.push(s);
    if (s.availableBytes !== undefined && s.availableBytes < abortBelowAvailableBytes && onAbort) {
      onAbort(`machine available memory fell to ${(s.availableBytes / GB).toFixed(2)} GB`);
      onAbort = null;
    }
  };
  if (process.platform === "win32") {
    proc = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(here, "sample-windows.ps1"), "-TargetPid", String(pid ?? 0), "-IntervalMs", String(intervalMs)], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    createInterface({ input: proc.stdout }).on("line", (l) => {
      try {
        check(JSON.parse(l));
      } catch {
        /* partial line */
      }
    });
  } else {
    linuxTimer = setInterval(() => {
      const m = memorySnapshot();
      const s = { t: Date.now(), availableBytes: m.availableBytes, systemCacheBytes: m.cacheBytes, swapUsedBytes: m.swapUsedBytes };
      try {
        const st = readFileSync(`/proc/${pid}/status`, "utf8");
        const io = readFileSync(`/proc/${pid}/io`, "utf8");
        s.procWorkingSet = Number(st.match(/VmRSS:\s+(\d+)/)[1]) * 1024;
        s.procPrivateBytes = Number(st.match(/RssAnon:\s+(\d+)/)?.[1] ?? 0) * 1024;
        s.procIoReadBytesTotal = Number(io.match(/read_bytes:\s+(\d+)/)[1]);
        s.procAlive = true;
      } catch {
        s.procAlive = false;
      }
      check(s);
    }, intervalMs);
  }
  return {
    samples,
    async stop() {
      if (proc) proc.kill();
      if (linuxTimer) clearInterval(linuxTimer);
      await new Promise((r) => setTimeout(r, 50));
      return summarize(samples);
    },
  };
}

/** Peak/min/deltas over a run. Cumulative counters are differenced first-to-last. */
export function summarize(samples) {
  const s = samples.filter(Boolean);
  if (!s.length) return { samples: 0 };
  const peak = (k) => Math.max(...s.map((x) => x[k] ?? -Infinity));
  const min = (k) => Math.min(...s.map((x) => x[k] ?? Infinity));
  const delta = (k) => {
    const v = s.map((x) => x[k]).filter((x) => typeof x === "number");
    return v.length >= 2 ? v[v.length - 1] - v[0] : null;
  };
  const f = (x) => (Number.isFinite(x) ? x : null);
  return {
    samples: s.length,
    durationMs: s[s.length - 1].t - s[0].t,
    procPeakWorkingSetBytes: f(peak("procWorkingSet")),
    procPeakPrivateBytes: f(peak("procPrivateBytes")),
    procPeakWorkingSetPrivateBytes: f(peak("procWorkingSetPrivate")),
    procIoReadBytes: delta("procIoReadBytesTotal"),
    procPageFaults: delta("procPageFaultsTotal"),
    systemMinAvailableBytes: f(min("availableBytes")),
    systemPeakCacheBytes: f(peak("systemCacheBytes")),
    systemPeakCommittedBytes: f(peak("committedBytes")),
    systemPeakPagefileUsedMb: f(peak("pagefileUsedMb")),
    systemDiskReadBytes: delta("diskReadBytesTotal"),
    systemPagesInput: delta("pagesInputTotal"),
  };
}

export function stats(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1)) : 0;
  const median = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, mean, sd, median, min: v[0], max: v[v.length - 1], cv: mean ? sd / mean : 0 };
}
