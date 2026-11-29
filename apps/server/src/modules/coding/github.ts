import https from "node:https";
import { z } from "zod";
import { publicLookup } from "../integrations/transport";
import { AppError } from "../shared";

const oid = z.string().regex(/^[a-f0-9]{40}$/);
export const remoteInput = z
  .object({
    owner: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/),
    name: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z0-9_.-]+$/)
      .refine((v) => v !== "." && v !== ".." && !v.endsWith(".git")),
    branch: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[A-Za-z0-9_/-][A-Za-z0-9_./-]*$/)
      .refine(
        (v) =>
          !v.startsWith("/") &&
          !v.endsWith("/") &&
          !v.includes("..") &&
          !v.includes("//") &&
          !v
            .split("/")
            .some(
              (p) =>
                p.startsWith(".") || p.endsWith(".lock") || p.endsWith("."),
            ),
      ),
    token: z
      .string()
      .min(8)
      .max(4096)
      .regex(/^[A-Za-z0-9_]+$/)
      .optional(),
    expectedRevision: z.number().int().min(0),
    confirm: z.literal(true),
  })
  .strict();
export type RemoteInput = z.infer<typeof remoteInput>;
export type GitEntry = {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size?: number;
};

/** Fixed GitHub hosts only; public-address pinning, TLS verification and bounded responses. */
export async function githubRequest(
  url: URL,
  token: string | null,
  signal: AbortSignal,
  options: {
    maxBytes?: number;
    body?: unknown;
    archive?: boolean;
    redirect?: boolean;
  } = {},
): Promise<{ data: Buffer; location?: string }> {
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !["api.github.com", "codeload.github.com"].includes(url.hostname) ||
    (options.body !== undefined &&
      (url.hostname !== "api.github.com" || url.pathname !== "/graphql"))
  )
    throw AppError.invalid("Unsupported GitHub request.");
  signal = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const lookup = await publicLookup(url.hostname, signal);
  const body =
    options.body === undefined
      ? undefined
      : Buffer.from(JSON.stringify(options.body));
  if (body && body.length > 2 * 1024 ** 2)
    throw AppError.invalid("Remote publication exceeds 2 MB.");
  const limit = options.maxBytes ?? 2 * 1024 ** 2;
  return new Promise((resolve, reject) => {
    const request = https.request(
      url,
      {
        method: body ? "POST" : "GET",
        agent: false,
        lookup,
        signal,
        rejectUnauthorized: true,
        maxHeaderSize: 16384,
        headers: {
          Accept: options.archive
            ? "application/zip"
            : "application/vnd.github+json",
          "Accept-Encoding": "identity",
          "User-Agent": "Nexus-LLM/0.2 Git",
          "X-GitHub-Api-Version": "2026-03-10",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body
            ? {
                "Content-Type": "application/json",
                "Content-Length": String(body.length),
              }
            : {}),
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status === 302 && options.redirect && response.headers.location) {
          const location = response.headers.location;
          response.destroy();
          resolve({ data: Buffer.alloc(0), location });
          return;
        }
        const type = String(response.headers["content-type"] ?? "").split(
          ";",
        )[0];
        if (
          status !== 200 ||
          String(response.headers["content-encoding"] ?? "identity") !==
            "identity" ||
          !(options.archive
            ? ["application/zip", "application/x-zip-compressed"].includes(
                type!,
              )
            : type === "application/json")
        ) {
          response.destroy();
          reject(
            AppError.invalid(
              `GitHub returned HTTP ${status} or an unsupported response. Check repository access, token permissions and rate limits.`,
            ),
          );
          return;
        }
        if (Number(response.headers["content-length"] ?? 0) > limit) {
          response.destroy();
          reject(
            AppError.invalid(
              "Remote repository response exceeds its size limit.",
            ),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > limit) {
            response.destroy();
            reject(
              AppError.invalid(
                "Remote repository response exceeds its size limit.",
              ),
            );
          } else chunks.push(chunk);
        });
        response.once("end", () => resolve({ data: Buffer.concat(chunks) }));
        for (const event of ["error", "aborted"])
          response.once(event, () =>
            reject(
              AppError.unavailable("The GitHub response was interrupted."),
            ),
          );
      },
    );
    request.once("error", () =>
      reject(AppError.unavailable("The GitHub request failed or timed out.")),
    );
    request.end(body);
  });
}
const prefix = (input: Pick<RemoteInput, "owner" | "name">) =>
  `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.name)}`;
export class GithubRepository {
  constructor(
    readonly input: Pick<RemoteInput, "owner" | "name" | "branch">,
    private readonly token: string | null,
    private readonly signal: AbortSignal,
  ) {}
  private async json(path: string) {
    const { data } = await githubRequest(
      new URL(path, "https://api.github.com"),
      this.token,
      this.signal,
    );
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
    } catch {
      throw AppError.invalid("GitHub returned invalid JSON.");
    }
  }
  async head() {
    const data = await this.json(
      `${prefix(this.input)}/git/ref/heads/${this.input.branch.split("/").map(encodeURIComponent).join("/")}`,
    );
    const ref = z
      .object({
        ref: z.string(),
        object: z.object({ type: z.literal("commit"), sha: oid }),
      })
      .parse(data);
    if (ref.ref !== `refs/heads/${this.input.branch}`)
      throw AppError.invalid("GitHub returned a different branch.");
    return ref.object.sha;
  }
  async tree(commit: string): Promise<GitEntry[]> {
    oid.parse(commit);
    const result = z
      .object({
        truncated: z.literal(false),
        tree: z
          .array(
            z.object({
              path: z.string().max(1024),
              mode: z.string(),
              type: z.string(),
              sha: oid,
              size: z.number().int().nonnegative().optional(),
            }),
          )
          .max(5000),
      })
      .safeParse(
        await this.json(
          `${prefix(this.input)}/git/trees/${commit}?recursive=1`,
        ),
      );
    if (!result.success)
      throw AppError.invalid(
        "Remote tree is truncated, unsupported or exceeds 5,000 entries.",
      );
    return result.data.tree;
  }
  async archive(commit: string) {
    oid.parse(commit);
    const url = new URL(
      `https://api.github.com${prefix(this.input)}/zipball/${commit}`,
    );
    const result = await githubRequest(url, this.token, this.signal, {
      redirect: true,
      archive: true,
      maxBytes: 10 * 1024 ** 2,
    });
    if (!result.location) return result.data;
    const next = new URL(result.location);
    // Only GitHub's archive host for this exact repository and immutable commit can receive the token.
    const expected = `/${this.input.owner}/${this.input.name}/legacy.zip/${commit}`;
    if (
      next.hostname !== "codeload.github.com" ||
      next.pathname.toLowerCase() !== expected.toLowerCase() ||
      next.search
    )
      throw AppError.invalid(
        "GitHub archive redirected outside the selected repository.",
      );
    return (
      await githubRequest(next, this.token, this.signal, {
        archive: true,
        maxBytes: 10 * 1024 ** 2,
      })
    ).data;
  }
  async blob(sha: string) {
    oid.parse(sha);
    const data = z
      .object({
        sha: oid,
        encoding: z.literal("base64"),
        size: z.number().int().min(0).max(200000),
        content: z.string().max(280000),
      })
      .parse(await this.json(`${prefix(this.input)}/git/blobs/${sha}`));
    if (data.sha !== sha)
      throw AppError.invalid("GitHub returned a different blob.");
    const bytes = Buffer.from(data.content, "base64");
    if (bytes.length !== data.size)
      throw AppError.invalid("Remote blob size mismatch.");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  }
  async commit(
    expectedHead: string,
    message: string,
    edits: { path: string; content: string | null }[],
  ) {
    if (!this.token)
      throw AppError.invalid(
        "Add a repository token with Contents write permission before publishing.",
      );
    const { data } = await githubRequest(
      new URL("https://api.github.com/graphql"),
      this.token,
      this.signal,
      {
        body: {
          query:
            "mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}",
          variables: {
            input: {
              branch: {
                repositoryNameWithOwner: `${this.input.owner}/${this.input.name}`,
                branchName: this.input.branch,
              },
              expectedHeadOid: expectedHead,
              message: { headline: message },
              fileChanges: {
                additions: edits
                  .filter((e) => e.content !== null)
                  .map((e) => ({
                    path: e.path,
                    contents: Buffer.from(e.content!).toString("base64"),
                  })),
                deletions: edits
                  .filter((e) => e.content === null)
                  .map((e) => ({ path: e.path })),
              },
            },
          },
        },
      },
    );
    let result;
    try {
      result = JSON.parse(data.toString("utf8"));
    } catch {
      throw AppError.unavailable(
        "GitHub's commit response could not be read. Check remote history before retrying.",
      );
    }
    if (result.errors?.length)
      throw AppError.conflict(
        "GitHub rejected publication. Check branch protection, token permissions and whether the branch changed; refresh the review before retrying.",
      );
    return oid.parse(result.data?.createCommitOnBranch?.commit?.oid);
  }
}
