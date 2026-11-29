import { afterEach, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Resolver } from "node:dns/promises";
import https from "node:https";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { newId, nowIso } from "../../apps/server/src/modules/shared";
import {
  GithubRepository,
  githubRequest,
  remoteInput,
} from "../../apps/server/src/modules/coding/github";
import { gitBlobHash } from "../../apps/server/src/modules/coding/remotes";
import { parseRepository } from "../../apps/server/src/modules/coding/parser";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});
const source = "export function add(a: number, b: number) { return a-b; }\n";
const corrected = source.replace("a-b", "a+b");
const oldHead = "a".repeat(40),
  newHead = "b".repeat(40);
const input = {
  owner: "example",
  name: "source",
  branch: "main",
  token: "github_pat_private_test_value",
  expectedRevision: 0,
  confirm: true,
};
const archive = (files: Record<string, string>) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([path, content]) => [
          path,
          strToU8(content),
        ]),
      ),
    ),
  );
async function fixture() {
  const env = await testContext();
  cleanup.push(env.cleanup);
  const { ctx } = env;
  const tenant = await ctx.tenants.create("Remote Git");
  const user = await ctx.identity.createUser({
    username: "remote-owner",
    displayName: "Owner",
    password: "correct horse remote test",
    platformRole: "owner",
  });
  const other = await ctx.identity.createUser({
    username: "remote-other",
    displayName: "Other",
    password: "correct horse other test",
    platformRole: "owner",
  });
  const project = newId("project");
  await ctx.db.run(
    "INSERT INTO projects (id,tenant_id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)",
    [project, tenant.id, user.id, "Remote project", nowIso(), nowIso()],
  );
  const head = vi
    .spyOn(GithubRepository.prototype, "head")
    .mockResolvedValue(oldHead);
  const tree = vi.spyOn(GithubRepository.prototype, "tree").mockResolvedValue([
    { path: "math.ts", mode: "100644", type: "blob", sha: gitBlobHash(source) },
    {
      path: "link.ts",
      mode: "120000",
      type: "blob",
      sha: gitBlobHash("math.ts"),
    },
    {
      path: ".env",
      mode: "100644",
      type: "blob",
      sha: gitBlobHash("SECRET=ignored"),
    },
  ]);
  const zip = vi.spyOn(GithubRepository.prototype, "archive").mockResolvedValue(
    archive({
      "example-source/math.ts": source,
      "example-source/link.ts": "math.ts",
      "example-source/.env": "SECRET=ignored",
    }),
  );
  const blob = vi
    .spyOn(GithubRepository.prototype, "blob")
    .mockResolvedValue(source);
  const commit = vi
    .spyOn(GithubRepository.prototype, "commit")
    .mockResolvedValue(newHead);
  const repository = await ctx.codingRemotes.import(
    tenant.id,
    user.id,
    project,
    input,
  );
  async function edit(content = corrected) {
    const file = await ctx.coding.file(
      tenant.id,
      user.id,
      repository.id,
      "math.ts",
    );
    const current = await ctx.coding.owned(tenant.id, user.id, repository.id);
    const proposal = await ctx.coding.propose(
      tenant.id,
      user.id,
      repository.id,
      current.revision,
      "Fix addition",
      [{ path: "math.ts", beforeSha: file.sha256, content }],
    );
    await ctx.coding.decide(
      tenant.id,
      user.id,
      repository.id,
      proposal.id,
      true,
    );
  }
  return {
    ...env,
    tenant,
    user,
    other,
    project,
    repository,
    head,
    tree,
    zip,
    blob,
    commit,
    edit,
  };
}

it("imports immutable verified Git files, excludes symlinks/secrets and encrypts owner-private credentials", async () => {
  const f = await fixture(),
    { ctx, tenant, user, repository } = f;
  expect(
    (await ctx.coding.files(tenant.id, user.id, repository.id)).files.map(
      (f) => f.path,
    ),
  ).toEqual(["math.ts"]);
  expect(f.zip).toHaveBeenCalledWith(oldHead);
  const row = await ctx.db.get<{ credential: string }>(
    "SELECT credential FROM coding_remotes WHERE repository_id=?",
    [repository.id],
  );
  expect(row!.credential).not.toContain(input.token);
  expect(ctx.box.open(row!.credential)).toBe(input.token);
  const info = await ctx.codingRemotes.info(tenant.id, user.id, repository.id);
  expect(JSON.stringify(info)).not.toContain(input.token);
  expect(JSON.stringify(info)).not.toContain(row!.credential);
  for (const action of [
    () => ctx.codingRemotes.info(tenant.id, f.other.id, repository.id),
    () => ctx.codingRemotes.preview(tenant.id, f.other.id, repository.id),
    () =>
      ctx.codingRemotes.credential(tenant.id, f.other.id, repository.id, {
        token: null,
      }),
    () => ctx.codingRemotes.import(tenant.id, f.other.id, f.project, input),
  ])
    await expect(action()).rejects.toThrow(/not found/);
  const foreign = await ctx.tenants.create("Foreign workspace");
  await expect(
    ctx.codingRemotes.info(foreign.id, user.id, repository.id),
  ).rejects.toThrow(/not found/);
});

it("rejects tampered archives and stale replacements without changing saved source or credentials", async () => {
  const f = await fixture();
  f.zip.mockResolvedValue(archive({ "root/math.ts": corrected }));
  f.blob.mockResolvedValue(corrected);
  await expect(
    f.ctx.codingRemotes.import(f.tenant.id, f.user.id, f.project, {
      ...input,
      expectedRevision: 1,
    }),
  ).rejects.toThrow(/does not match/);
  f.zip.mockResolvedValue(archive({ "root/math.ts": source }));
  f.blob.mockResolvedValue(source);
  await f.edit();
  await expect(
    f.ctx.codingRemotes.import(f.tenant.id, f.user.id, f.project, {
      ...input,
      expectedRevision: 1,
    }),
  ).rejects.toThrow(/snapshot changed/);
  expect(
    (
      await f.ctx.coding.file(
        f.tenant.id,
        f.user.id,
        f.repository.id,
        "math.ts",
      )
    ).content,
  ).toBe(corrected);
  expect(
    await f.ctx.codingRemotes.info(f.tenant.id, f.user.id, f.repository.id),
  ).toMatchObject({ authenticated: true, base_commit: oldHead });
});

it("recovers attribute-transformed archive text from verified immutable blobs", async () => {
  const f = await fixture();
  f.zip.mockResolvedValue(
    archive({ "root/math.ts": source.replaceAll("\n", "\r\n") }),
  );
  const imported = await f.ctx.codingRemotes.import(
    f.tenant.id,
    f.user.id,
    f.project,
    { ...input, expectedRevision: 1 },
  );
  expect(f.blob).toHaveBeenCalledWith(gitBlobHash(source));
  expect(
    (await f.ctx.coding.file(f.tenant.id, f.user.id, imported.id, "math.ts"))
      .content,
  ).toBe(source);
});

it("publishes only the reviewed revision, fences remote races and rejects duplicate publication", async () => {
  const f = await fixture(),
    { ctx, tenant, user, repository } = f;
  await f.edit();
  const review = await ctx.codingRemotes.preview(
    tenant.id,
    user.id,
    repository.id,
  );
  expect(review.diff).toContain("+" + corrected.trim());
  const body = {
    revision: review.revision,
    reviewHash: review.reviewHash,
    message: "Fix addition",
    confirm: true,
  };
  await expect(
    ctx.codingRemotes.publish(tenant.id, user.id, repository.id, {
      ...body,
      confirm: false,
    }),
  ).rejects.toThrow();
  f.head.mockResolvedValue(newHead);
  await expect(
    ctx.codingRemotes.publish(tenant.id, user.id, repository.id, body),
  ).rejects.toThrow(/remote branch changed/);
  expect(f.commit).not.toHaveBeenCalled();
  f.head.mockResolvedValue(oldHead);
  await f.edit(corrected + "export const version=2;\n");
  await expect(
    ctx.codingRemotes.publish(tenant.id, user.id, repository.id, body),
  ).rejects.toThrow(/changed.*Review/);
  const newer = await ctx.codingRemotes.preview(
    tenant.id,
    user.id,
    repository.id,
  );
  const result = await ctx.codingRemotes.publish(
    tenant.id,
    user.id,
    repository.id,
    { ...body, revision: newer.revision, reviewHash: newer.reviewHash },
  );
  expect(result.commit).toBe(newHead);
  expect(f.commit).toHaveBeenCalledOnce();
  expect(f.commit.mock.calls[0]![0]).toBe(oldHead);
  expect(f.commit.mock.calls[0]![2]).toEqual([
    { path: "math.ts", content: corrected + "export const version=2;\n" },
  ]);
  expect(
    await ctx.codingRemotes.info(tenant.id, user.id, repository.id),
  ).toMatchObject({ base_commit: newHead });
  await expect(
    ctx.codingRemotes.publish(tenant.id, user.id, repository.id, body),
  ).rejects.toThrow(/changed/);
});

it("does not advance local publication state after an uncertain remote response and can remove saved access", async () => {
  const f = await fixture();
  await f.edit();
  const review = await f.ctx.codingRemotes.preview(
    f.tenant.id,
    f.user.id,
    f.repository.id,
  );
  f.commit.mockRejectedValue(new Error(input.token));
  await expect(
    f.ctx.codingRemotes.publish(f.tenant.id, f.user.id, f.repository.id, {
      revision: review.revision,
      reviewHash: review.reviewHash,
      message: "Fix",
      confirm: true,
    }),
  ).rejects.toThrow(/not confirmed/);
  expect(
    await f.ctx.codingRemotes.info(f.tenant.id, f.user.id, f.repository.id),
  ).toMatchObject({ base_commit: oldHead });
  await f.ctx.codingRemotes.credential(
    f.tenant.id,
    f.user.id,
    f.repository.id,
    { token: null },
  );
  expect(
    (await f.ctx.db.get<{ credential: string | null }>(
      "SELECT credential FROM coding_remotes WHERE repository_id=?",
      [f.repository.id],
    ))!.credential,
  ).toBeNull();
  await f.ctx.coding.importZip(
    f.tenant.id,
    f.user.id,
    f.project,
    "replacement.zip",
    archive({ "math.ts": source }),
  );
  expect(
    await f.ctx.codingRemotes.info(f.tenant.id, f.user.id, f.repository.id),
  ).toBeNull();
});

it("refuses excluded remote paths and validates archive folder boundaries", async () => {
  const f = await fixture();
  const repo = await f.ctx.coding.owned(
    f.tenant.id,
    f.user.id,
    f.repository.id,
  );
  const proposal = await f.ctx.coding.propose(
    f.tenant.id,
    f.user.id,
    f.repository.id,
    repo.revision,
    "Add link file",
    [{ path: "link.ts", beforeSha: null, content: "export const n=1;" }],
  );
  await f.ctx.coding.decide(
    f.tenant.id,
    f.user.id,
    f.repository.id,
    proposal.id,
    true,
  );
  await expect(
    f.ctx.codingRemotes.preview(f.tenant.id, f.user.id, f.repository.id),
  ).rejects.toThrow(/excluded paths/);
  await expect(
    parseRepository({
      zip: archive({ "one/a.ts": "", "two/b.ts": "" }),
      stripRoot: true,
    }),
  ).rejects.toThrow(/enclosing folders/);
  await expect(
    parseRepository({
      zip: archive({ "root/../outside.ts": "" }),
      stripRoot: true,
    }),
  ).rejects.toThrow(/unsafe/);
  for (const branch of [
    "../main",
    "main.lock",
    "refs//heads",
    "/main",
    "main/",
    "bad?name",
  ])
    expect(remoteInput.safeParse({ ...input, branch }).success).toBe(false);
});

it("requires authentication and CSRF for all remote mutations", async () => {
  const f = await fixture(),
    app = await buildServer(f.ctx);
  cleanup.push(() => app.close());
  const session = await f.ctx.identity.createSession(f.user.id, f.tenant.id, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  for (const [method, url, payload] of [
    ["POST", `/api/studio/projects/${f.project}/repository/github`, input],
    ["POST", `/api/studio/coding/${f.repository.id}/remote/preview`, {}],
    ["POST", `/api/studio/coding/${f.repository.id}/remote/publish`, {}],
    [
      "PUT",
      `/api/studio/coding/${f.repository.id}/remote/credential`,
      { token: null },
    ],
  ] as const) {
    expect(
      (
        await app.inject({
          method,
          url,
          payload,
          cookies: { nxllm_session: session.token },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method,
          url,
          payload,
          headers: { "x-nexus-llm": "studio" },
        })
      ).statusCode,
    ).toBe(401);
  }
});

it("keeps GitHub transport on pinned public hosts, caps responses and sends atomic expected-head commits", async () => {
  vi.spyOn(Resolver.prototype, "resolve4").mockResolvedValue([
    "8.8.8.8",
  ] as any);
  vi.spyOn(Resolver.prototype, "resolve6").mockRejectedValue(
    new Error("no AAAA"),
  );
  let body = Buffer.from(
      JSON.stringify({
        data: { createCommitOnBranch: { commit: { oid: newHead } } },
      }),
    ),
    status = 200;
  let headers: Record<string, string> = { "content-type": "application/json" };
  let sent: any;
  const request = vi.spyOn(https, "request").mockImplementation(((
    url: any,
    opts: any,
    callback: any,
  ) => {
    expect(opts).toMatchObject({
      agent: false,
      rejectUnauthorized: true,
      maxHeaderSize: 16384,
    });
    expect(opts.lookup).toBeTypeOf("function");
    const req = new EventEmitter() as any;
    req.end = (bytes?: Buffer) => {
      if (bytes) sent = JSON.parse(bytes.toString());
      queueMicrotask(() => {
        const response = new PassThrough() as any;
        response.statusCode = status;
        response.headers = headers;
        callback(response);
        if (!response.destroyed) response.end(body);
      });
    };
    return req;
  }) as any);
  const signal = new AbortController().signal,
    client = new GithubRepository(input, input.token, signal);
  expect(
    await client.commit(oldHead, "Reviewed", [
      { path: "math.ts", content: corrected },
    ]),
  ).toBe(newHead);
  expect(sent.variables.input).toMatchObject({
    expectedHeadOid: oldHead,
    branch: { repositoryNameWithOwner: "example/source", branchName: "main" },
  });
  expect(
    Buffer.from(
      sent.variables.input.fileChanges.additions[0].contents,
      "base64",
    ).toString(),
  ).toBe(corrected);
  for (const raw of [
    "http://api.github.com/x",
    "https://api.github.com.evil.test/x",
    "https://127.0.0.1/x",
    "https://user:secret@api.github.com/x",
  ])
    await expect(
      githubRequest(new URL(raw), input.token, signal),
    ).rejects.toThrow(/Unsupported/);
  expect(request).toHaveBeenCalledOnce();
  body = Buffer.alloc(2049);
  await expect(
    githubRequest(new URL("https://api.github.com/x"), null, signal, {
      maxBytes: 2048,
    }),
  ).rejects.toThrow(/size limit/);
  status = 302;
  headers = { location: "https://evil.test/archive" };
  await expect(client.archive(oldHead)).rejects.toThrow(/outside/);
  expect(request).toHaveBeenCalledTimes(3);
});

it("applies the publication to a real Git commit without changing excluded files", async () => {
  const f = await fixture();
  const root = join(f.dir, "remote-git");
  mkdirSync(root);
  const git = (args: string[], input?: string) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.autocrlf=false",
        "-c",
        "commit.gpgsign=false",
        "-c",
        `core.hooksPath=${join(f.dir, "empty-hooks")}`,
        ...args,
      ],
      {
        cwd: root,
        encoding: "utf8",
        input,
        windowsHide: true,
        env: {
          ...process.env,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
          GIT_AUTHOR_NAME: "Test",
          GIT_AUTHOR_EMAIL: "test@example.invalid",
          GIT_COMMITTER_NAME: "Test",
          GIT_COMMITTER_EMAIL: "test@example.invalid",
        },
      },
    ).trim();
  git(["init", "--quiet", "--initial-branch=main"]);
  writeFileSync(join(root, "math.ts"), source);
  writeFileSync(join(root, "retained.bin"), Buffer.from([0, 1, 255]));
  git(["add", "."]);
  git(["commit", "--quiet", "-m", "Base"]);
  const base = git(["rev-parse", "HEAD"]);
  await f.ctx.db.run(
    "UPDATE coding_remotes SET base_commit=? WHERE repository_id=?",
    [base, f.repository.id],
  );
  f.head.mockImplementation(async () => git(["rev-parse", "HEAD"]));
  f.commit.mockImplementation(async (expected, message, edits) => {
    expect(git(["rev-parse", "HEAD"])).toBe(expected);
    for (const edit of edits)
      writeFileSync(join(root, edit.path), edit.content!);
    git(["add", "math.ts"]);
    const tree = git(["write-tree"]);
    const commit = git(["commit-tree", tree, "-p", expected, "-m", message]);
    git(["update-ref", "refs/heads/main", commit, expected]);
    return commit;
  });
  await f.edit();
  const review = await f.ctx.codingRemotes.preview(
    f.tenant.id,
    f.user.id,
    f.repository.id,
  );
  const result = await f.ctx.codingRemotes.publish(
    f.tenant.id,
    f.user.id,
    f.repository.id,
    {
      revision: review.revision,
      reviewHash: review.reviewHash,
      message: "Fix addition",
      confirm: true,
    },
  );
  expect(result.commit).toBe(git(["rev-parse", "HEAD"]));
  expect(readFileSync(join(root, "math.ts"), "utf8")).toBe(corrected);
  expect(readFileSync(join(root, "retained.bin"))).toEqual(
    Buffer.from([0, 1, 255]),
  );
  expect(git(["rev-parse", "HEAD:math.ts"])).toBe(gitBlobHash(corrected));
});
