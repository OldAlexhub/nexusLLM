import { createHash } from "node:crypto";
import { z } from "zod";
import type { AppContext } from "../../context";
import { fromJson, toJson } from "../db";
import { AppError, nowIso } from "../shared";
import { gitDiff } from "./diff";
import { GithubRepository, remoteInput, type GitEntry } from "./github";
import { parseRepository } from "./parser";

type Remote = {
  repository_id: string;
  owner: string;
  name: string;
  branch: string;
  base_commit: string;
  tree_entries: string;
  baseline: string;
  credential: string | null;
};
type Source = {
  path: string;
  content: string;
  sha256: string;
  diagnostics: string;
};
export const publicationInput = z
  .object({
    revision: z.number().int().positive(),
    reviewHash: z.string().regex(/^[a-f0-9]{64}$/),
    message: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[^\r\n\x00-\x1f]+$/),
    confirm: z.literal(true),
  })
  .strict();
export const gitBlobHash = (content: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(content)}\0`)
    .update(content)
    .digest("hex");
const hash = (value: unknown) =>
  createHash("sha256").update(toJson(value)).digest("hex");

export class CodingRemotes {
  private readonly active = new Set<string>();
  constructor(
    private readonly ctx: Pick<
      AppContext,
      "db" | "coding" | "box" | "audit" | "rateLimiter" | "automation"
    >,
  ) {}
  private async run<T>(
    tenantId: string,
    userId: string,
    work: (signal: AbortSignal) => Promise<T>,
  ) {
    await this.ctx.automation.authorize(tenantId, userId, "chat.use");
    const key = `${tenantId}:${userId}`;
    if (this.active.has(key))
      throw AppError.conflict(
        "A remote Git operation is already running. Wait for it to finish.",
      );
    if (this.ctx.rateLimiter.take(`git:${key}`, 10))
      throw AppError.conflict(
        "Remote Git request limit reached. Wait a minute and retry.",
      );
    this.active.add(key);
    try {
      return await work(AbortSignal.timeout(90000));
    } finally {
      this.active.delete(key);
    }
  }
  private async owned(tenantId: string, userId: string, id: string) {
    const repository = await this.ctx.coding.owned(tenantId, userId, id);
    const remote = await this.ctx.db.get<Remote>(
      "SELECT * FROM coding_remotes WHERE repository_id=? AND tenant_id=? AND user_id=?",
      [id, tenantId, userId],
    );
    if (!remote) throw AppError.notFound("Connected GitHub repository");
    return { repository, remote };
  }
  private client(remote: Remote, signal: AbortSignal) {
    return new GithubRepository(
      remote,
      remote.credential ? this.ctx.box.open(remote.credential) : null,
      signal,
    );
  }
  async info(tenantId: string, userId: string, id: string) {
    await this.ctx.coding.owned(tenantId, userId, id);
    return (
      (await this.ctx.db.get(
        "SELECT owner,name,branch,base_commit,(credential IS NOT NULL) AS authenticated FROM coding_remotes WHERE repository_id=? AND tenant_id=? AND user_id=?",
        [id, tenantId, userId],
      )) ?? null
    );
  }
  async import(
    tenantId: string,
    userId: string,
    projectId: string,
    input: unknown,
  ) {
    const body = remoteInput.parse(input);
    return this.run(tenantId, userId, async (signal) => {
      if (
        !(await this.ctx.db.get(
          "SELECT id FROM projects WHERE id=? AND tenant_id=? AND user_id=?",
          [projectId, tenantId, userId],
        ))
      )
        throw AppError.notFound("Project");
      const client = new GithubRepository(body, body.token ?? null, signal);
      const commit = await client.head();
      const tree = await client.tree(commit);
      const regular = tree.filter(
        (e) =>
          e.type === "blob" &&
          ["100644", "100755"].includes(e.mode) &&
          (e.size === undefined || e.size <= 200000),
      );
      const archive = await client.archive(commit);
      const parsed = await parseRepository({
        zip: archive,
        stripRoot: true,
        allowedPaths: regular.map((e) => e.path),
      });
      const entries = new Map(regular.map((e) => [e.path, e]));
      // GitHub archives can apply checkout attributes (for example CRLF for PowerShell).
      // Recover the exact committed bytes from immutable blobs; never normalize blindly.
      const different = parsed.files.filter(
        (file) => gitBlobHash(file.content) !== entries.get(file.path)?.sha,
      );
      if (different.length > 10)
        throw AppError.invalid(
          "Too many archive files differ from Git blobs. Import a smaller repository.",
        );
      const canonical = [];
      for (const file of different) {
        const entry = entries.get(file.path);
        if (!entry)
          throw AppError.invalid(
            "The archive contains a file outside the selected Git tree.",
          );
        const content = await client.blob(entry.sha);
        if (gitBlobHash(content) !== entry.sha)
          throw AppError.invalid(
            "Remote archive content does not match the selected Git commit. Import stopped.",
          );
        canonical.push({ path: file.path, content });
      }
      if (canonical.length) {
        const repaired = new Map(
          (await parseRepository({ files: canonical })).files.map((file) => [
            file.path,
            file,
          ]),
        );
        parsed.files = parsed.files.map(
          (file) => repaired.get(file.path) ?? file,
        );
      }
      signal.throwIfAborted();
      return this.ctx.db.transaction(async () => {
        const saved = await this.ctx.coding.importSnapshot(
          tenantId,
          userId,
          projectId,
          `${body.owner}/${body.name}@${body.branch}`,
          parsed,
          createHash("sha256").update(archive).digest("hex"),
          body.expectedRevision,
        );
        await this.ctx.db.run(
          "INSERT INTO coding_remotes (repository_id,tenant_id,user_id,owner,name,branch,base_commit,tree_entries,baseline,credential,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
          [
            saved.id,
            tenantId,
            userId,
            body.owner,
            body.name,
            body.branch,
            commit,
            toJson(tree),
            toJson(
              Object.fromEntries(parsed.files.map((f) => [f.path, f.sha256])),
            ),
            body.token ? this.ctx.box.seal(body.token) : null,
            nowIso(),
          ],
        );
        await this.ctx.audit.record({
          tenantId,
          actor: { type: "user", id: userId },
          action: "coding.remote.import",
          target: { type: "repository", id: saved.id },
          details: { commit, files: saved.files },
        });
        return { ...saved, commit };
      });
    });
  }
  private async plan(tenantId: string, userId: string, id: string) {
    const { repository, remote } = await this.owned(tenantId, userId, id);
    const files = await this.ctx.db.all<Source>(
      "SELECT path,content,sha256,diagnostics FROM coding_files WHERE repository_id=? ORDER BY path",
      [id],
    );
    const before = new Map(
      Object.entries(fromJson<Record<string, string>>(remote.baseline, {})),
    );
    const current = new Map(files.map((f) => [f.path, f]));
    const tree = new Map(
      fromJson<GitEntry[]>(remote.tree_entries, []).map((e) => [e.path, e]),
    );
    const edits = [...new Set([...before.keys(), ...current.keys()])]
      .sort()
      .flatMap((path) => {
        const file = current.get(path);
        if (before.get(path) === file?.sha256) return [];
        if (file && fromJson<unknown[]>(file.diagnostics, []).length)
          throw AppError.invalid(
            "Correct source syntax errors before publishing.",
          );
        const original = tree.get(path);
        if (
          [...tree.keys()].some(
            (existing) =>
              existing !== path &&
              existing.toLowerCase() === path.toLowerCase(),
          )
        )
          throw AppError.invalid(
            "A remote path differs only in capitalization. Use Git patch export to resolve it.",
          );
        if (original && (!before.has(path) || original.mode !== "100644"))
          throw AppError.invalid(
            "Remote publication only changes imported regular text files; executable files and excluded paths require Git patch export.",
          );
        for (const [ancestor, entry] of tree)
          if (path.startsWith(ancestor + "/") && entry.type !== "tree")
            throw AppError.invalid(
              "A remote file, symlink or submodule blocks the proposed path.",
            );
        return [{ path, content: file?.content ?? null }];
      });
    if (
      edits.length > 10 ||
      edits.reduce((n, e) => n + Buffer.byteLength(e.content ?? ""), 0) >
        1024 ** 2
    )
      throw AppError.invalid(
        "Publish at most ten changed files and 1 MB of source per commit. Export a Git patch for larger changes.",
      );
    const reviewHash = hash({
      id,
      owner: remote.owner,
      name: remote.name,
      branch: remote.branch,
      head: remote.base_commit,
      revision: repository.revision,
      edits,
    });
    return { repository, remote, files, tree, edits, reviewHash };
  }
  async preview(tenantId: string, userId: string, id: string) {
    return this.run(tenantId, userId, async (signal) => {
      const plan = await this.plan(tenantId, userId, id);
      const client = this.client(plan.remote, signal);
      const head = await client.head();
      if (head !== plan.remote.base_commit)
        throw AppError.conflict(
          "The remote branch changed. Export local patches, then import the latest remote source into a separate project to reconcile changes.",
        );
      const diffs = [];
      for (const edit of plan.edits) {
        const entry = plan.tree.get(edit.path);
        const before = entry ? await client.blob(entry.sha) : null;
        if (before !== null && gitBlobHash(before) !== entry!.sha)
          throw AppError.invalid("Remote blob integrity check failed.");
        diffs.push(gitDiff(edit.path, before, edit.content));
      }
      if (
        (await this.ctx.coding.owned(tenantId, userId, id)).revision !==
        plan.repository.revision
      )
        throw AppError.conflict(
          "Source changed while preparing the remote review.",
        );
      return {
        owner: plan.remote.owner,
        name: plan.remote.name,
        branch: plan.remote.branch,
        baseCommit: head,
        revision: plan.repository.revision,
        reviewHash: plan.reviewHash,
        diff: diffs.join(""),
        files: plan.edits.length,
        authenticated: !!plan.remote.credential,
      };
    });
  }
  async publish(tenantId: string, userId: string, id: string, input: unknown) {
    const body = publicationInput.parse(input);
    return this.run(tenantId, userId, (signal) =>
      this.ctx.db.transaction(async () => {
        await this.ctx.db.get(
          "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
          [`coding:${tenantId}:${userId}`],
        );
        await this.ctx.db.get(
          "SELECT id FROM coding_repositories WHERE id=? FOR UPDATE",
          [id],
        );
        const plan = await this.plan(tenantId, userId, id);
        if (
          body.revision !== plan.repository.revision ||
          body.reviewHash !== plan.reviewHash
        )
          throw AppError.conflict(
            "Source or remote settings changed. Review the new diff before publishing.",
          );
        if (!plan.edits.length)
          throw AppError.invalid("There are no source changes to publish.");
        const client = this.client(plan.remote, signal);
        if ((await client.head()) !== plan.remote.base_commit)
          throw AppError.conflict(
            "The remote branch changed. Publication stopped without overwriting it.",
          );
        await this.ctx.automation.authorize(tenantId, userId, "chat.use");
        let commit;
        try {
          commit = await client.commit(
            plan.remote.base_commit,
            body.message,
            plan.edits,
          );
        } catch {
          throw AppError.conflict(
            "Publication was not confirmed. Check GitHub history and branch permissions before retrying; a lost response may mean the commit succeeded. Nexus will not overwrite a changed branch.",
          );
        }
        // Keep excluded files/directories unchanged; the next review compares against this exact publication.
        for (const edit of plan.edits) {
          if (edit.content === null) plan.tree.delete(edit.path);
          else {
            plan.tree.set(edit.path, {
              path: edit.path,
              type: "blob",
              mode: "100644",
              sha: gitBlobHash(edit.content),
            });
            const parts = edit.path.split("/");
            for (let i = 1; i < parts.length; i++) {
              const path = parts.slice(0, i).join("/");
              if (!plan.tree.has(path))
                plan.tree.set(path, {
                  path,
                  type: "tree",
                  mode: "040000",
                  sha: "",
                });
            }
          }
        }
        const occupiedDirectories = new Set<string>();
        for (const entry of plan.tree.values())
          if (entry.type !== "tree") {
            const parts = entry.path.split("/");
            for (let i = 1; i < parts.length; i++)
              occupiedDirectories.add(parts.slice(0, i).join("/"));
          }
        for (const [path, entry] of plan.tree)
          if (entry.type === "tree" && !occupiedDirectories.has(path))
            plan.tree.delete(path);
        await this.ctx.db.run(
          "UPDATE coding_remotes SET base_commit=?,tree_entries=?,baseline=? WHERE repository_id=?",
          [
            commit,
            toJson([...plan.tree.values()]),
            toJson(
              Object.fromEntries(plan.files.map((f) => [f.path, f.sha256])),
            ),
            id,
          ],
        );
        await this.ctx.audit.record({
          tenantId,
          actor: { type: "user", id: userId },
          action: "coding.remote.publish",
          target: { type: "repository", id },
          details: {
            commit,
            previousCommit: plan.remote.base_commit,
            files: plan.edits.length,
          },
        });
        return {
          commit,
          url: `https://github.com/${plan.remote.owner}/${plan.remote.name}/commit/${commit}`,
        };
      }),
    );
  }
  async credential(
    tenantId: string,
    userId: string,
    id: string,
    input: unknown,
  ) {
    const { token } = z
      .object({ token: remoteInput.shape.token.unwrap().nullable() })
      .strict()
      .parse(input);
    return this.ctx.db.transaction(async () => {
      await this.ctx.db.get(
        "SELECT id FROM coding_repositories WHERE id=? FOR UPDATE",
        [id],
      );
      await this.owned(tenantId, userId, id);
      await this.ctx.db.run(
        "UPDATE coding_remotes SET credential=? WHERE repository_id=?",
        [token ? this.ctx.box.seal(token) : null, id],
      );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: userId },
        action: "coding.remote.credential",
        target: { type: "repository", id },
        details: { authenticated: !!token },
      });
      return { authenticated: !!token };
    });
  }
}
