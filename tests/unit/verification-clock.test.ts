import { expect, it, vi } from "vitest";
import { VerificationClock } from "../../apps/server/src/modules/security/verification-clock";
import {
  totpCode,
  verifyTotp,
} from "../../apps/server/src/modules/security/totp";

const anchor = () => Date.now() - performance.now();
it("corrects 63s drift with corroborated time and keeps only one TOTP window", async () => {
  const wall = Date.now();
  const reference = anchor() - 63000;
  const read = vi.fn(async (url: string) =>
    url.includes("apple.com") ? reference + 120000 : reference,
  );
  const clock = new VerificationClock(true, read);
  const [now] = await Promise.all([clock.now(), clock.now()]);
  expect(Math.abs(now - wall + 63000)).toBeLessThan(1000);
  await clock.now();
  expect(read).toHaveBeenCalledTimes(3);
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  // Fixed fixture to keep the test independent of real codes or step boundaries.
  const time = 1700000000000;
  expect(verifyTotp(secret, totpCode(secret, time), time)).toBe(true);
  expect(verifyTotp(secret, totpCode(secret, time + 63000), time)).toBe(false);
});
it("uses the system clock without network access when disabled", async () => {
  const read = vi.fn(async () => 0);
  expect(
    Math.abs((await new VerificationClock(false, read).now()) - Date.now()),
  ).toBeLessThan(100);
  expect(read).not.toHaveBeenCalled();
});
it("never takes a correction from one source or inconsistent timestamps", async () => {
  for (const offsets of [[63000], [-120000, 63000, 120000], []]) {
    const clock = new VerificationClock(true, async () => {
      const offset = offsets.pop();
      if (offset === undefined) throw Error("offline");
      return anchor() + offset;
    });
    expect(Math.abs((await clock.now()) - Date.now())).toBeLessThan(100);
  }
});
it("blocks excessive clock differences even between refreshes", async () => {
  const clock = new VerificationClock(true, async () => anchor() + 600000);
  await expect(clock.now()).rejects.toThrow(/five minutes/);
  await expect(clock.now()).rejects.toThrow(/five minutes/);
});
it("handles a host clock repair and expires an unrefreshable correction", async () => {
  const elapsed = vi.spyOn(performance, "now").mockReturnValue(0);
  const system = vi.spyOn(Date, "now").mockReturnValue(1700000063000);
  let online = true;
  const clock = new VerificationClock(true, async () => {
    if (!online) throw Error("offline");
    return 1700000000000;
  });
  try {
    expect(await clock.now()).toBe(1700000000000);
    online = false;
    elapsed.mockReturnValue(1000000);
    system.mockReturnValue(1700001063000);
    expect(await clock.now()).toBe(1700001000000);
    elapsed.mockReturnValue(3600001);
    system.mockReturnValue(1700003663001);
    await expect(clock.now()).rejects.toThrow(/refresh verification time/);
    system.mockReturnValue(1700003600001);
    expect(await clock.now()).toBe(1700003600001);
  } finally {
    elapsed.mockRestore();
    system.mockRestore();
  }
});
