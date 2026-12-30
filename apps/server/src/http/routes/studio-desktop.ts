import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import type { AppContext } from "../../context";
import { AppError } from "../../modules/shared";
import { requireStudioHeader, requireUser } from "../helpers";
import release from "../../../../desktop/release.json";

export function registerDesktop(app: FastifyInstance, ctx: AppContext) {
  const dir = join(ctx.config.runtimeDir, "desktop-releases");
  const stored = join(dir, release.sha256 + ".exe");
  const verified = new Map<string, string>();
  async function matches(file: string) {
    const stat = await lstat(file).catch(() => null);
    if (!stat?.isFile() || stat.size !== release.bytes) return false;
    const id = [stat.ino, stat.mtimeMs, stat.ctimeMs].join("-");
    if (verified.get(file) === id) return true;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest("hex") !== release.sha256) return false;
    verified.set(file, id);
    return true;
  }
  async function find() {
    if (await matches(stored)) return stored;
    const local =
      ctx.config.desktopDir && join(ctx.config.desktopDir, release.name);
    if (local && (await matches(local))) return local;
    return null;
  }
  app.get("/api/studio/desktop", async (req) => {
    const user = await requireUser(ctx, req);
    return {
      ...release,
      available: !!(await find()),
      canPublish: user.platformRole === "owner" && req.surface === "private",
    };
  });
  app.get("/api/studio/desktop/windows", async (req, reply) => {
    await requireUser(ctx, req);
    const file = await find();
    if (!file)
      throw AppError.notFound("The Windows installer for this release");
    return reply
      .type("application/octet-stream")
      .header(
        "Content-Disposition",
        'attachment; filename="' + release.name + '"',
      )
      .header("Content-Length", String(release.bytes))
      .send(createReadStream(file));
  });
  app.post("/api/studio/desktop/windows", async (req) => {
    requireStudioHeader(req);
    const user = await requireUser(ctx, req);
    if (user.platformRole !== "owner" || req.surface !== "private")
      throw AppError.forbidden();
    if (await find())
      throw AppError.conflict("This installer is already available.");
    const upload = await req.file({
      limits: { files: 1, fileSize: release.bytes + 1, fields: 0 },
    });
    if (!upload) throw AppError.invalid("Select the Windows installer.");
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
}
