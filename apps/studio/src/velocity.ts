type Sample = {
  route: string;
  first: number;
  total: number;
  activity?: number;
  server?: number;
};

const duration = (n: unknown): number | undefined =>
  typeof n === "number" &&
  Number.isFinite(n) &&
  n >= 0 &&
  n <= Number.MAX_SAFE_INTEGER
    ? n
    : undefined;

function field(value: unknown, key: string): unknown {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

const identifier = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 256 && !!value.trim();

// Keep only clocks and the admitted configuration. A done event is provisional
// until clean EOF, since the stream can still fail or be cancelled.
export function measure(now = () => performance.now()) {
  const start = now();
  let route: string | undefined;
  let first: number | undefined;
  let sample: Sample | undefined;
  let invalid = duration(start) === undefined;
  return {
    event(kind: string, data: unknown) {
      if (invalid || sample || kind === "error") {
        invalid = true;
        return;
      }
      if (kind === "start") {
        const model = field(data, "modelId");
        const adapter = field(data, "adapterId");
        const effort = field(data, "effort");
        if (
          route ||
          field(data, "skill") != null ||
          !identifier(model) ||
          !(adapter === null || identifier(adapter)) ||
          !identifier(effort)
        ) {
          invalid = true;
          return;
        }
        route = JSON.stringify([model, adapter, effort]);
      } else if (kind === "delta") {
        const text = field(data, "text");
        if (!route || typeof text !== "string") invalid = true;
        else if (first === undefined && text.trim()) first = now() - start;
      } else if (kind === "done") {
        const total = now() - start;
        if (
          !route ||
          field(data, "status") !== "complete" ||
          first === undefined ||
          duration(first) === undefined ||
          duration(total) === undefined ||
          total < first
        ) {
          invalid = true;
          return;
        }
        const stats = field(data, "stats");
        const server = duration(field(stats, "latencyMs"));
        const activity = duration(field(stats, "ttftMs"));
        sample = {
          route,
          first,
          total,
          server,
          activity:
            server !== undefined && activity !== undefined && activity > server
              ? undefined
              : activity,
        };
      }
    },
    discard() {
      invalid = true;
      route = sample = undefined;
    },
    result: () => (invalid ? undefined : sample),
  };
}

export type Reading = ReturnType<typeof measure>;
export type Report = {
  current: Sample;
  previous?: Pick<Sample, "first" | "total">;
};

export class TurnHistory {
  private active?: Reading;
  private last?: Sample;

  reset() {
    this.active?.discard();
    this.active = this.last = undefined;
  }

  begin(timing: boolean, compare: boolean) {
    this.active?.discard();
    if (!compare) this.last = undefined;
    this.active = timing || compare ? measure() : undefined;
    return this.active;
  }

  discard(turn: Reading) {
    if (this.active === turn) {
      turn.discard();
      this.active = undefined;
    }
  }

  finish(turn: Reading, compare: boolean): Report | undefined {
    if (this.active !== turn) return;
    this.active = undefined;
    const current = turn.result();
    if (!current) return;
    const previous =
      compare && this.last?.route === current.route
        ? { first: this.last.first, total: this.last.total }
        : undefined;
    this.last = compare ? current : undefined;
    return { current, previous };
  }
}
