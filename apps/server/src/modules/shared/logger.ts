/**
 * Structured, single-line logs on stdout/stderr. Nexus Server captures both streams, redacts known secrets and
 * filters by level words, so each line starts with an upper-case level. Never pass secrets or client content here.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const LABEL: Record<LogLevel, string> = { debug: "DEBUG", info: "INFO", warn: "WARNING", error: "ERROR" };

function serialize(fields: Record<string, unknown>): string {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v instanceof Error) out[k] = { name: v.name, message: v.message };
    else if (v !== undefined) out[k] = v;
  }
  return Object.keys(out).length ? ` ${JSON.stringify(out)}` : "";
}

export function createLogger(opts: { level?: LogLevel; bindings?: Record<string, unknown>; sink?: (line: string, level: LogLevel) => void } = {}): Logger {
  const min = ORDER[opts.level ?? "info"];
  const bindings = opts.bindings ?? {};
  const sink =
    opts.sink ??
    ((line: string, level: LogLevel) => {
      (level === "error" || level === "warn" ? process.stderr : process.stdout).write(`${line}\n`);
    });
  const write = (level: LogLevel, msg: string, fields?: Record<string, unknown>) => {
    if (ORDER[level] < min) return;
    sink(`${new Date().toISOString()} ${LABEL[level]} ${msg}${serialize({ ...bindings, ...fields })}`, level);
  };
  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
    child: (b) => createLogger({ ...opts, bindings: { ...bindings, ...b } }),
  };
}

export const silentLogger: Logger = createLogger({ sink: () => {} });
