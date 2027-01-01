import { spawn, type ChildProcess } from "node:child_process";
import { hostname } from "node:os";
import { existsSync } from "node:fs";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context";
import { requireUser, requireStudioHeader, parse } from "../helpers";
import { AppError } from "../../modules/shared";

const request = z.strictObject({
  op: z.enum(["view", "start", "pause", "resume", "cancel"]),
});
async function json(file: string) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err: any) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

// The repository and research root are local administrator choices. Never take
// executable names, paths, environment settings or CLI switches from HTTP.
export function registerNvnm(app: FastifyInstance, ctx: AppContext) {
  const base = process.cwd(),
    root = process.env.NVNM_ROOT || "";
  const script = join(base, "research", "nvnm", "campaign.py");
  const configured =
    process.env.NXLLM_NVNM_ENABLED === "1" &&
    process.platform === "win32" &&
    isAbsolute(root) &&
    existsSync(script) &&
    existsSync(join(root, "infer.exe"));
  let child: ChildProcess | undefined,
    last: string | undefined,
    busy = false;
  const stop = join(root, "STOP"),
    pause = join(root, "PAUSE");
  app.addHook("onClose", async () => {
    if (child) await writeFile(stop, "studio");
  });
  app.post("/api/studio/nvnm", { bodyLimit: 512 }, async (req, reply) => {
    requireStudioHeader(req);
    const user = await requireUser(ctx, req);
    if (user.platformRole !== "owner") throw AppError.forbidden();
    reply.header("Cache-Control", "private, no-store");
    const { op } = parse(request, req.body);
    const enabled = configured && req.surface === "private";
    if (op !== "view") {
      if (!enabled)
        throw AppError.forbidden(
          "Research controls require an opted-in private Windows host.",
        );
      if (busy) throw AppError.conflict("Another control request is pending.");
      busy = true;
      try {
        if (op === "start") {
          if (child || existsSync(stop) || existsSync(pause))
            throw AppError.conflict(
              "A trial is active or the lab has a STOP or PAUSE marker.",
            );
          last = "Starting";
          const p = spawn("python.exe", ["-B", script, "studio"], {
            cwd: base,
            shell: false,
            windowsHide: true,
            stdio: "ignore",
          });
          child = p;
          p.once("error", () => {
            last = "Cannot start the Python worker.";
            child = undefined;
          });
          p.once("close", (code) => {
            if (child !== p) return;
            last = existsSync(stop)
              ? "Cancelled. Check the lab before clearing STOP locally."
              : code === 0
                ? "Finished"
                : "Worker failed. Check local prerequisites and the campaign lock.";
            child = undefined;
          });
        } else {
          if (!child) throw AppError.conflict("There is no Studio trial.");
          if (op === "cancel") {
            await writeFile(stop, "studio");
            last = "Stopping";
          }
          if (op === "pause") {
            await writeFile(pause, "studio");
            last = "Pausing between trials";
          }
          if (op === "resume" && existsSync(pause)) {
            await unlink(pause);
            last = "Running";
          }
        }
      } finally {
        busy = false;
      }
    }
    const local15 = enabled
      ? await json(
          join(
            root,
            "phase15",
            hostname().toUpperCase(),
            "report",
            "study.json",
          ),
        )
      : null;
    const archive15 = await json(
      join(
        base,
        "benchmarks",
        "results",
        "nvnm-phase15",
        "MOHAMEDGAD",
        "study.json",
      ),
    );
    const local = enabled ? await json(join(root, "study.json")) : null;
    return {
      enabled,
      active: enabled && !!child,
      paused: enabled && existsSync(pause),
      stopped: enabled && existsSync(stop),
      last: enabled ? last : null,
      live: enabled && child ? await json(join(root, "status.json")) : null,
      historical: !local,
      atlas: await json(join(base, "research", "atlas", "tables", "dashboard.json")),
      phase15: { local: local15, archive: archive15 },
      study:
        local ??
        (await json(join(base, "benchmarks", "results", "nvnm", "study.json"))),
    };
  });
}
