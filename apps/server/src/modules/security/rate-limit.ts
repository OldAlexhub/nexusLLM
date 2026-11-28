/** In-memory token buckets. Per-process; acceptable because one Nexus LLM instance serves at a time. */
export class RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; updated: number }>();

  /** Returns 0 when allowed, otherwise seconds until a token is available. */
  take(key: string, perMinute: number, cost = 1, now = Date.now()): number {
    if (perMinute <= 0) return 0;
    const rate = perMinute / 60_000;
    const b = this.buckets.get(key) ?? { tokens: perMinute, updated: now };
    b.tokens = Math.min(perMinute, b.tokens + (now - b.updated) * rate);
    b.updated = now;
    if (b.tokens >= cost) {
      b.tokens -= cost;
      this.buckets.set(key, b);
      return 0;
    }
    this.buckets.set(key, b);
    return Math.ceil((cost - b.tokens) / rate / 1000);
  }

  /** Drops idle buckets so memory stays bounded. */
  sweep(maxIdleMs = 10 * 60_000, now = Date.now()): void {
    for (const [k, b] of this.buckets) if (now - b.updated > maxIdleMs) this.buckets.delete(k);
  }
}

/** Sign-in throttling: after 5 failures per username+IP in 15 minutes, wait. */
export class LoginGuard {
  private readonly failures = new Map<string, number[]>();

  private key(username: string, ip: string) {
    return `${username.toLowerCase()}|${ip}`;
  }

  check(username: string, ip: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const list = (this.failures.get(this.key(username, ip)) ?? []).filter((t) => now - t < 15 * 60_000);
    if (list.length < 5) return { allowed: true, retryAfterSeconds: 0 };
    return { allowed: false, retryAfterSeconds: Math.ceil((list[0]! + 15 * 60_000 - now) / 1000) };
  }

  fail(username: string, ip: string, now = Date.now()) {
    const k = this.key(username, ip);
    const list = (this.failures.get(k) ?? []).filter((t) => now - t < 15 * 60_000);
    list.push(now);
    this.failures.set(k, list);
  }

  succeed(username: string, ip: string) {
    this.failures.delete(this.key(username, ip));
  }
}
