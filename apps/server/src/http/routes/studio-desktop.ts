import { createHash, randomUUID, verify } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { AppContext } from "../../context";
import { AppError } from "../../modules/shared";
import { requireStudioHeader, requireUser } from "../helpers";
import windows from "../../../../desktop/release.json";
import companion from "../../../../vscode/release.json";
type Release = Pick<
  typeof windows,
  "name" | "version" | "bytes" | "sha256" | "signature"
>;

export function registerDesktop(app: FastifyInstance, ctx: AppContext) {
  return {
    ...registerFeed(app, ctx, false),
    vscode: registerFeed(app, ctx, true),
  };
}

function registerFeed(app: FastifyInstance, ctx: AppContext, editor: boolean) {
  const release = editor ? companion : windows;
  const path = editor ? "/api/studio/vscode" : "/api/studio/desktop";
  const downloadPath = path + (editor ? "/vsix" : "/windows");
  const suffix = editor ? ".vsix" : ".exe";
  const dir = join(
    ctx.config.runtimeDir,
    editor ? "vscode-releases" : "desktop-releases",
  );
  const stored = join(dir, release.sha256 + suffix);
  const key =
    ctx.config.desktopDir &&
    join(ctx.config.desktopDir, "..", "update-key.pem");
  const verified = new Map<string, string>();
  async function matches(file: string, expected: Release = release) {
    const stat = await lstat(file).catch(() => null);
    if (!stat?.isFile() || stat.size !== expected.bytes) return false;
    const id = [stat.ino, stat.mtimeMs, stat.ctimeMs, expected.sha256].join(
      "-",
    );
    if (verified.get(file) === id) return true;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest("hex") !== expected.sha256) return false;
    verified.set(file, id);
    return true;
  }
  // A newer signed manifest can be published independently of server deployments.
  // Fall back to the bundled release if the staged update is invalid or incomplete.
  async function latest() {
    if (!key) return;
    const manifest = join(dir, "latest.json");
    try {
      const stat = await lstat(manifest);
      if (!stat.isFile() || stat.size > 4096) return;
      const { name, version, bytes, sha256, signature } = JSON.parse(
        await readFile(manifest, "utf8"),
      );
      if (
        name !== release.name ||
        typeof version !== "string" ||
        !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(version) ||
        version.localeCompare(release.version, "en", { numeric: true }) <= 0 ||
        !Number.isSafeInteger(bytes) ||
        bytes < 1 ||
        bytes > (editor ? 64 : 512) * 1024 * 1024 ||
        typeof sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(sha256) ||
        typeof signature !== "string"
      )
        return;
      const signed = Buffer.from(
        JSON.stringify([
          editor ? "nexus-vscode" : "nexus-win-x64",
          name,
          version,
          bytes,
          sha256,
        ]),
      );
      if (
        !verify(
          null,
          signed,
          await readFile(key),
          Buffer.from(signature, "base64"),
        )
      )
        return;
      const info = { name, version, bytes, sha256, signature };
      const file = join(dir, sha256 + suffix);
      if (await matches(file, info)) return { file, info };
    } catch {
      // The manifest is optional, including on a server's first deployment.
    }
  }
  async function find() {
    const next = await latest();
    if (next) return next;
    if (await matches(stored)) return { file: stored, info: release };
    const local =
      ctx.config.desktopDir &&
      (editor
        ? join(
            ctx.config.desktopDir,
            "..",
            "..",
            "vscode",
            "dist",
            release.name,
          )
        : join(ctx.config.desktopDir, release.name));
    if (local && (await matches(local))) return { file: local, info: release };
    return null;
  }
  async function metadata() {
    const result = await find();
    return { ...(result?.info ?? release), available: !!result };
  }
  app.get(path, async (req) => {
    const user = await requireUser(ctx, req);
    return {
      ...(await metadata()),
      canPublish: user.platformRole === "owner" && req.surface === "private",
    };
  });
  async function download(reply: FastifyReply) {
    const result = await find();
    if (!result)
      throw AppError.notFound(
        editor
          ? "The VS Code extension for this release"
          : "The Windows installer for this release",
      );
    const { file, info } = result;
    return reply
      .type("application/octet-stream")
      .header(
        "Content-Disposition",
        'attachment; filename="' + release.name + '"',
      )
      .header("Content-Length", String(info.bytes))
      .send(createReadStream(file));
  }
  app.get(downloadPath, async (req, reply) => {
    await requireUser(ctx, req);
    return download(reply);
  });
  app.post(downloadPath, async (req) => {
    requireStudioHeader(req);
    const user = await requireUser(ctx, req);
    if (user.platformRole !== "owner" || req.surface !== "private")
      throw AppError.forbidden();
    if (await find())
      throw AppError.conflict("This installer is already available.");
    const upload = await req.file({
      limits: { files: 1, fileSize: release.bytes + 1, fields: 0 },
    });
    if (!upload)
      throw AppError.invalid(
        editor ? "Select the VSIX package." : "Select the Windows installer.",
      );
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, randomUUID() + ".part");
    try {
      await pipeline(upload.file, createWriteStream(tmp, { flags: "wx" }));
      if (upload.file.truncated || !(await matches(tmp)))
        throw AppError.invalid(
          "The file does not match the approved Nexus installer for this release.",
        );
      await rename(tmp, stored);
      return { available: true };
    } finally {
      verified.delete(tmp);
      await rm(tmp, { force: true });
    }
  });
  return {
    metadata,
    download,
  };
}
