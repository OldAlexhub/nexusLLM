import { Resolver } from "node:dns/promises";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { AppError } from "../shared";

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["192.88.99.0", 24],
  ["168.63.129.16", 32],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(network, prefix, "ipv4");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3ffe::", 16],
  ["3fff::", 20],
] as const)
  blocked.addSubnet(network, prefix, "ipv6");

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4
    ? !blocked.check(address, "ipv4")
    : family === 6 &&
        global6.check(address, "ipv6") &&
        !blocked.check(address, "ipv6");
}

export function endpoint(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw AppError.invalid("Enter a complete HTTPS endpoint URL.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    !url.hostname ||
    raw.length > 2000
  )
    throw AppError.invalid(
      "API endpoints must use HTTPS without embedded credentials or fragments.",
    );
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !publicAddress(host))
    throw AppError.invalid(
      "API tools cannot reach private, loopback, reserved or link-local addresses.",
    );
  return url;
}

/** A fresh resolver and pinned connection lookup prevent an allowed DNS result from changing at connect time. */
export async function publicLookup(
  hostname: string,
  signal: AbortSignal,
): Promise<LookupFunction> {
  const host = hostname.replace(/^\[|\]$/g, "");
  signal.throwIfAborted();
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  const abort = () => resolver.cancel();
  signal.addEventListener("abort", abort, { once: true });
  let addresses: { address: string; family: number }[] = [];
  try {
    const family = isIP(host);
    if (family) addresses = [{ address: host, family }];
    else {
      const results = await Promise.allSettled([
        resolver.resolve4(host),
        resolver.resolve6(host),
      ]);
      results.forEach((result, index) => {
        if (result.status === "fulfilled")
          addresses.push(
            ...result.value.map((address) => ({
              address,
              family: index === 0 ? 4 : 6,
            })),
          );
      });
    }
    signal.throwIfAborted();
    if (
      !addresses.length ||
      addresses.length > 16 ||
      addresses.some((item) => !publicAddress(item.address))
    )
      throw AppError.invalid(
        "The endpoint did not resolve exclusively to supported public addresses.",
      );
  } finally {
    signal.removeEventListener("abort", abort);
    resolver.cancel();
  }
  const pinned = addresses[0]!;
  return ((_host: string, options: { all?: boolean }, callback: Function) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  }) as LookupFunction;
}

/** GET only, normal TLS verification, no redirects/cookies/proxy/connection reuse, and a strict byte cap. */
export async function getPublicText(
  url: URL,
  bearer: string | null,
  signal: AbortSignal,
) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const lookup = await publicLookup(url.hostname, signal);
  signal.throwIfAborted();
  return new Promise<{
    status: number;
    bytes: number;
    text: string;
    truncated: boolean;
  }>((resolve, reject) => {
    const request = https.request(
      url,
      {
        method: "GET",
        agent: false,
        lookup,
        signal,
        maxHeaderSize: 8192,
        rejectUnauthorized: true,
        headers: {
          Accept: "application/json, text/plain",
          "Accept-Encoding": "identity",
          "User-Agent": "Nexus-LLM/0.2 API-tool",
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const type = String(response.headers["content-type"] ?? "")
          .split(";")[0]!
          .trim()
          .toLowerCase();
        const encoding = String(
          response.headers["content-encoding"] ?? "identity",
        ).toLowerCase();
        if (
          status < 200 ||
          status >= 300 ||
          !(
            type === "application/json" ||
            type.endsWith("+json") ||
            type === "text/plain"
          ) ||
          encoding !== "identity"
        ) {
          response.destroy();
          reject(
            AppError.invalid(
              `API returned HTTP ${status} or an unsupported response format. Redirects are not followed.`,
            ),
          );
          return;
        }
        if (Number(response.headers["content-length"] ?? 0) > 65536) {
          response.destroy();
          reject(AppError.invalid("API response exceeds the 64 KiB limit."));
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 65536) {
            response.destroy();
            reject(AppError.invalid("API response exceeds the 64 KiB limit."));
            return;
          }
          chunks.push(chunk);
        });
        response.once("error", () =>
          reject(AppError.unavailable("The API response was interrupted.")),
        );
        response.once("aborted", () =>
          reject(AppError.unavailable("The API response was interrupted.")),
        );
        response.once("end", () => {
          try {
            let text = new TextDecoder("utf-8", { fatal: true }).decode(
              Buffer.concat(chunks),
            );
            if (type !== "text/plain") {
              const parsed = JSON.parse(text);
              text = JSON.stringify(parsed, (_key, value: unknown) =>
                bearer && typeof value === "string"
                  ? value.split(bearer).join("[credential removed]")
                  : value,
              );
            }
            if (bearer) text = text.split(bearer).join("[credential removed]");
            resolve({
              status,
              bytes,
              text: text.slice(0, 6000),
              truncated: text.length > 6000,
            });
          } catch {
            reject(
              AppError.invalid("API response is not valid UTF-8 text or JSON."),
            );
          }
        });
      },
    );
    request.once("error", () =>
      reject(
        AppError.unavailable("The HTTPS API request failed or was cancelled."),
      ),
    );
    request.end();
  });
}
