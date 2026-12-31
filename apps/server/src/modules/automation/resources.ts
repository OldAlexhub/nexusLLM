import os from "node:os";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { diskSpace } from "../engine/hardware";
import type { Services } from "./operations";
import { inside, local } from "./schedule";
import type { Rules, Task as Assignment, Node as Operation } from "./plan";
type Node = Pick<Operation, "tool">;
type Task = Pick<Assignment, "id" | "priority" | "project_id"> & {
  data: Pick<Assignment["data"], "lastWindow" | "modelMs"> & {
    spec: Pick<Assignment["data"]["spec"], "overnight" | "quotaMB">;
  };
};
const counts = () =>
  os.cpus().reduce(
    (a, c) => ({
      idle: a.idle + c.times.idle,
      total: a.total + Object.values(c.times).reduce((x, y) => x + y, 0),
    }),
    { idle: 0, total: 0 },
  );
const mb = 1048576;
export const isModel = (n: Node) =>
  ["model", "research", "specialist", "repair"].includes(n.tool);
export const cost = (n: Node) =>
  n.tool === "science"
    ? 1536
    : n.tool === "ocr"
      ? 1024
      : isModel(n)
        ? 512
        : n.tool === "analysis"
          ? 256
          : n.tool === "export"
            ? 128
            : 64;
export function limits(r: Rules, t: Task, now: number) {
  const night = r.night,
    time = local(now, r.zone);
  const open = inside(time.time, night.start, night.end);
  const active =
    t.data.spec.overnight &&
    (open || !t.data.lastWindow || night.after !== "daytime");
  return {
    waiting: active && !open,
    open,
    day: time.day,
    active,
    cpu: active ? Math.min(night.cpu, r.cpu) : r.cpu,
    ramMB: active ? Math.min(night.ramMB, r.ramMB) : r.ramMB,
    diskMB: active ? Math.min(night.diskMB, r.diskMB) : r.diskMB,
    gpu: active ? Math.min(night.gpu, r.gpu) : r.gpu,
  };
}
export function pressure(
  sample: ReturnType<Resources["sample"]>,
  r: Rules,
  t: Task,
  nodes: Node[],
  now: number,
) {
  const cap = limits(r, t, now),
    need = nodes.reduce((a, n) => a + cost(n), 0);
  if (cap.waiting) return "Outside the permitted window";
  if (sample.freeMB < need + 256 || sample.reservedMB + need > cap.ramMB)
    return "Memory reservation unavailable";
  if (sample.diskMB < 128 || !cap.diskMB || !t.data.spec.quotaMB)
    return "Insufficient disk or quota";
  if (sample.cpu > cap.cpu) return "CPU target exceeded";
  if (sample.active >= r.concurrency) return "Concurrency limit";
  if (sample.busy && t.priority >= 2) return "Yielding to active model work";
  if (nodes.some(isModel)) {
    if (cap.active && t.data.modelMs >= r.night.modelSeconds * 1000)
      return "Night model budget exhausted";
    if (
      sample.gpu &&
      (sample.gpu.use > cap.gpu ||
        sample.gpu.used > r.vramMB ||
        sample.gpu.free < 256)
    )
      return "GPU budget reached";
    if (sample.inference) return "Inference reserved";
  }
}
export class Resources {
  readonly holds = new Map<string, { nodes: Node[]; project: string }>();
  private then = counts();
  private last = 0;
  private cpu = 0;
  private probe = 0;
  private gpu?: { use: number; free: number; used: number };
  constructor(private ctx: Services) {}
  sample() {
    const now = Date.now();
    if (now - this.last > 1000) {
      const n = counts();
      if (n.total > this.then.total)
        this.cpu = Math.round(
          100 * (1 - (n.idle - this.then.idle) / (n.total - this.then.total)),
        );
      this.then = n;
      this.last = now;
    }
    if (now - this.probe > 15000) {
      this.probe = now;
      const exe =
        process.platform === "win32"
          ? join(
              process.env.SystemRoot ?? "C:\\Windows",
              "System32",
              "nvidia-smi.exe",
            )
          : "/usr/bin/nvidia-smi";
      if (existsSync(exe))
        execFile(
          exe,
          [
            "--query-gpu=utilization.gpu,memory.free,memory.used",
            "--format=csv,noheader,nounits",
          ],
          { timeout: 2000, windowsHide: true },
          (e, s) => {
            const [use, free, used] = s
              .trim()
              .split(/\r?\n/)[0]!
              .split(",")
              .map(Number);
            this.gpu =
              !e && [use, free, used].every(Number.isFinite)
                ? { use: use!, free: free!, used: used! }
                : undefined;
          },
        );
    }
    const workers = this.ctx.engine.pool.status(),
      nodes = Array.from(this.holds.values()).flatMap((x) => x.nodes);
    return {
      cpu: this.cpu,
      gpu: this.gpu,
      freeMB: Math.floor(os.freemem() / mb),
      diskMB: Math.floor((diskSpace(process.cwd())?.freeBytes ?? 0) / mb),
      active: this.holds.size,
      reservedMB: nodes.reduce((a, n) => a + cost(n), 0),
      inference: nodes.some(isModel),
      busy: workers.some((w) => w.inflight || w.queued),
      modelMB: Math.round(
        workers.reduce((a, w) => a + w.estimateBytes, 0) / mb,
      ),
      workerQueue: workers.reduce((a, w) => a + w.queued, 0),
      rssMB: Math.ceil(process.memoryUsage().rss / mb),
    };
  }
  reserve(t: Task, nodes: Node[], rules: Rules[]) {
    const s = this.sample(),
      project = t.project_id ?? t.id;
    for (const r of rules) {
      const cause = pressure(s, r, t, nodes, Date.now());
      if (cause) return cause;
    }
    for (const h of this.holds.values()) {
      if (h.project === project) return "Project operation in progress";
      if (
        h.nodes.some((a) =>
          nodes.some(
            (b) =>
              b.tool === a.tool ||
              [a.tool, b.tool].every((x) => ["baseline", "tests"].includes(x)),
          ),
        )
      )
        return "Tool busy";
    }
    this.holds.set(t.id, { nodes, project });
  }
}
