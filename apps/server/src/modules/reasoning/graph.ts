import { createHash } from "node:crypto";
import { AppError } from "../shared";
export type Step = {
  id: string;
  objective: string;
  inputs: string[];
  depends: string[];
  executor: string;
  expected: string;
  check: string;
  budget: number;
  timeoutMs: number;
  retries: number;
  when?: () => boolean;
  run: (signal: AbortSignal) => unknown | Promise<unknown>;
  verify: (output: unknown) => boolean;
  alternative?: (signal: AbortSignal) => unknown | Promise<unknown>;
};
type State = "pending" | "complete" | "failed" | "blocked" | "skipped";
export function validatePlan(
  steps: Pick<Step, "id" | "depends" | "timeoutMs" | "budget" | "retries">[],
) {
  const ids = new Set(steps.map((n) => n.id)),
    done = new Set<string>();
  if (
    !ids.size ||
    steps.length > 32 ||
    ids.size !== steps.length ||
    steps.some(
      (n) =>
        !n.id ||
        !Number.isSafeInteger(n.timeoutMs) ||
        n.timeoutMs <= 0 ||
        !Number.isSafeInteger(n.budget) ||
        n.budget < 1 ||
        n.budget > 32 ||
        ![0, 1, 2, 3].includes(n.retries),
    )
  )
    throw Error("Invalid operation or budget");
  while (done.size < steps.length) {
    const count = done.size;
    for (const n of steps)
      if (n.depends.every((k) => done.has(k))) done.add(n.id);
    if (count === done.size) throw Error("Cycle or missing dependency");
  }
}
export class Plan {
  readonly values = new Map<string, unknown>();
  readonly status = new Map<string, State>();
  readonly failures: string[] = [];
  readonly corrections: string[] = [];
  private seen = new Set<string>();
  retriesUsed = 0;
  constructor(
    readonly steps: Step[],
    readonly signal: AbortSignal,
    private remaining: number,
  ) {
    validatePlan(steps);
    for (const n of steps) this.status.set(n.id, "pending");
  }
  async execute(width = 1) {
    while ([...this.status.values()].includes("pending")) {
      this.signal.throwIfAborted();
      const ready = this.steps.filter(
        (n) =>
          this.status.get(n.id) === "pending" &&
          n.depends.every((k) => this.status.get(k) !== "pending"),
      );
      await Promise.all(
        ready.slice(0, width >= 2 ? 2 : 1).map(async (n) => {
          if (n.depends.some((k) => this.status.get(k) !== "complete")) {
            this.status.set(n.id, "blocked");
            return;
          }
          if (n.when && !n.when()) {
            this.status.set(n.id, "skipped");
            return;
          }
          const deadline = AbortSignal.any([
            this.signal,
            AbortSignal.timeout(n.timeoutMs),
          ]);
          for (let attempt = 0; attempt <= n.retries; attempt++) {
            const method = attempt ? n.alternative : n.run;
            if (!method || (attempt && this.remaining <= 0)) break;
            const key = createHash("sha256")
              .update(JSON.stringify([n.id, n.inputs, n.executor, !!attempt]))
              .digest("hex");
            if (this.seen.has(key)) break;
            if (attempt) {
              this.remaining--;
              this.retriesUsed++;
            }
            let failure = "validation";
            try {
              deadline.throwIfAborted();
              let onTimeout: () => void = () => {};
              const expired = new Promise<never>((_, reject) => {
                onTimeout = () => reject(deadline.reason);
                deadline.addEventListener("abort", onTimeout, { once: true });
              });
              const value = await Promise.race([
                Promise.resolve().then(() => method(deadline)),
                expired,
              ]).finally(() =>
                deadline.removeEventListener("abort", onTimeout),
              );
              deadline.throwIfAborted();
              if (n.verify(value)) {
                this.values.set(n.id, value);
                this.status.set(n.id, "complete");
                if (attempt) this.corrections.push(n.id);
                return;
              }
            } catch (e) {
              this.signal.throwIfAborted();
              if (
                e instanceof AppError &&
                e.code !== "unavailable" &&
                e.code !== "not_found"
              )
                throw e;
              failure = deadline.aborted ? "timeout" : "execution";
            }
            this.seen.add(key);
            this.failures.push(n.id + " " + failure);
          }
          this.status.set(n.id, "failed");
        }),
      );
    }
    return this;
  }
}
export function step(
  id: string,
  depends: string[],
  executor: string,
  check: string,
  run: Step["run"],
  verify: Step["verify"],
  extra: Partial<Step> = {},
): Step {
  return {
    id,
    depends,
    objective: id,
    inputs: depends,
    executor,
    expected: check,
    check,
    budget: 1,
    timeoutMs: 30000,
    retries: 0,
    run,
    verify,
    ...extra,
  };
}
