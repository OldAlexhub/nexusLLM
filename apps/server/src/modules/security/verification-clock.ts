import { randomUUID } from "node:crypto";
import { request } from "node:https";
import { AppError } from "../shared";

// HTTP origin timestamps are estimates, not a substitute for OS time sync.
// Use separate TLS origins, no redirects or cookies, and no login data.
const origins = [
  "https://www.gstatic.com/generate_204",
  "https://www.apple.com/library/test/success.html",
  "https://www.cloudflare.com/robots.txt",
];
const timeout = 2500;
const maxCorrection = 5 * 60_000;
const refreshInterval = 15 * 60_000;

async function sample(url: string): Promise<number> {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const req = request(
      url + "?t=" + randomUUID(),
      {
        method: "HEAD",
        rejectUnauthorized: true,
        agent: false,
        signal: AbortSignal.timeout(timeout),
        headers: { "Cache-Control": "no-cache, no-store" },
      },
      (res) => {
        const end = performance.now();
        res.resume();
        const date = Date.parse(res.headers.date ?? "");
        if (
          ![200, 204].includes(res.statusCode ?? 0) ||
          Number(res.headers.age ?? 0) !== 0 ||
          end - started > timeout ||
          !Number.isFinite(date)
        )
          return reject(Error("No fresh time sample"));
        // HTTP dates have one-second precision. Estimate origin time at the
        // midpoint of the request, relative to the process monotonic clock.
        resolve(date + 500 - (started + end) / 2);
      },
    );
    req.once("error", reject);
    req.end();
  });
}

export class VerificationClock {
  private anchor?: number;
  private checkAfter = 0;
  private expires = 0;
  private excessiveDrift = false;
  private pending?: Promise<void>;

  constructor(
    private readonly enabled: boolean,
    private readonly read = sample,
  ) {}

  private async refresh() {
    const results = await Promise.allSettled(
      origins.map((url) => this.read(url)),
    );
    const now = performance.now();
    const values = results
      .flatMap((r) =>
        r.status === "fulfilled" && Number.isFinite(r.value) ? [r.value] : [],
      )
      .sort((a, b) => a - b);
    this.checkAfter = now + 60_000;
    if (
      values.length < 2 ||
      !values.some((v, i) => i > 0 && v - values[i - 1]! <= 2000)
    )
      return;
    const estimate =
      values.length === 3 ? values[1]! : (values[0]! + values[1]!) / 2;
    this.excessiveDrift = Math.abs(estimate + now - Date.now()) > maxCorrection;
    if (this.excessiveDrift) return;
    this.anchor = estimate;
    this.checkAfter = now + refreshInterval;
    this.expires = now + 60 * 60_000;
  }

  async now(): Promise<number> {
    if (!this.enabled) return Date.now();
    if (this.pending || performance.now() >= this.checkAfter) {
      this.pending ??= this.refresh().finally(() => {
        this.pending = undefined;
      });
      await this.pending;
    }
    const now = performance.now();
    if (this.excessiveDrift)
      throw AppError.unavailable(
        "Server time differs by over five minutes. An administrator needs to synchronize the server.",
      );
    if (this.anchor === undefined) return Date.now(); // Offline operation.
    const verified = this.anchor + now;
    if (now < this.expires) return verified;
    if (Math.abs(verified - Date.now()) < 5000) return Date.now();
    // Don't silently revert to a known bad clock.
    throw AppError.unavailable(
      "Unable to refresh verification time. Check the server clock or try again shortly.",
    );
  }
}
