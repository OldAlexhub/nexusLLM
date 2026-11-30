import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import type { StudioRuntimes } from "./studio-runtime";
import { AppError } from "../shared";

/** Loopback-only optional service. It inherits no database credentials or app secrets. */
export class ManagedSearch {
  private child: ChildProcess | null = null;
  private starting: Promise<string> | null = null;
  private url: string | null = null;
  constructor(private runtime: StudioRuntimes) {}
  async ensure(): Promise<string> {
    if (this.url && this.child?.exitCode === null) return this.url;
    if (this.starting) return this.starting;
    if (!this.runtime.describe("search").ready)
      throw AppError.unavailable(
        "Install the local web-search service in Skills & Integrations.",
      );
    this.starting = this.start().finally(() => (this.starting = null));
    return this.starting;
  }
  private start(): Promise<string> {
    const root = this.runtime.path("search");
    return new Promise((done, reject) => {
      const child = spawn(
        join(root, "python/python.exe"),
        [join(root, "search-worker.py")],
        {
          cwd: root,
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
          env: {
            SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
            PATH: join(root, "python"),
            PYTHONUTF8: "1",
            PYTHONUNBUFFERED: "1",
            PYTHONDONTWRITEBYTECODE: "1",
            TEMP: root,
            TMP: root,
          },
        },
      );
      this.child = child;
      let stdout = "",
        ready = false;
      const fail = () => {
        clearTimeout(timer);
        if (!ready)
          reject(
            AppError.unavailable(
              "Local web search could not start. Reinstall its runtime and run the connectivity test.",
            ),
          );
      };
      const timer = setTimeout(() => {
        child.kill();
        fail();
      }, 90000);
      child.stderr.on("data", () => {}); // Provider diagnostics may include private search queries.
      child.stdout.on("data", (b) => {
        stdout = (stdout + b).slice(-10000);
        for (const line of stdout.split(/\r?\n/))
          try {
            const item = JSON.parse(line);
            if (
              !ready &&
              item.ready &&
              Number.isInteger(item.port) &&
              item.port > 0 &&
              item.port <= 65535
            ) {
              ready = true;
              clearTimeout(timer);
              this.url = `http://127.0.0.1:${item.port}/search`;
              done(this.url);
            }
          } catch {}
      });
      child.on("error", fail);
      child.on("exit", () => {
        if (this.child === child) {
          this.child = null;
          this.url = null;
        }
        fail();
      });
      child.stdin.on("error", () => {});
    });
  }
  close() {
    this.child?.stdin?.end();
    this.child?.kill();
    this.child = null;
    this.url = null;
  }
}
