import { Worker } from "node:worker_threads";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db";
import { AppError, newId, nowIso, slugify } from "../shared";

export const exportInput = z.object({
  format: z.enum([
    "pdf",
    "docx",
    "xlsx",
    "csv",
    "pptx",
    "md",
    "txt",
    "json",
    "ts",
    "js",
    "py",
    "svg",
  ]),
  title: z.string().trim().min(1).max(120),
  text: z.string().max(120000).default(""),
  rows: z
    .array(
      z
        .array(
          z.union([
            z.string().max(10000),
            z.number().finite(),
            z.boolean(),
            z.null(),
          ]),
        )
        .max(256),
    )
    .max(50001)
    .optional(),
});
export type FileOwner = {
  tenantId: string;
  userId?: string | null;
  apiKeyId?: string | null;
  conversationId?: string | null;
};
const formats: Record<z.infer<typeof exportInput>["format"], string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  json: "application/json",
  ts: "text/plain; charset=utf-8",
  js: "text/plain; charset=utf-8",
  py: "text/plain; charset=utf-8",
  svg: "image/svg+xml",
};
let active = 0;
export async function renderFile(
  raw: unknown,
  signal: AbortSignal,
): Promise<{ name: string; mime: string; content: Buffer }> {
  const input = exportInput.parse(raw);
  if (input.format === "svg")
    throw AppError.invalid(
      "SVG exports are created by the measured chart tool, not arbitrary markup.",
    );
  if (input.rows && input.rows.reduce((n, r) => n + r.length, 0) > 100000)
    throw AppError.invalid("Exports are limited to 100,000 cells.");
  if (!input.text.trim() && !input.rows?.length)
    throw AppError.invalid("Provide report text or table data.");
  if (active >= 2)
    throw AppError.unavailable(
      "Two exports are already being prepared. Retry shortly.",
    );
  active++;
  try {
    const content = await new Promise<Buffer>((resolve, reject) => {
      const worker = new Worker(
        new URL("./export-worker.mjs", import.meta.url),
        {
          workerData: input,
          resourceLimits: {
            maxOldGenerationSizeMb: 256,
            maxYoungGenerationSizeMb: 32,
          },
        },
      );
      let settled = false;
      const done = (error?: Error, bytes?: Buffer) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        void worker
          .terminate()
          .then(() => (error ? reject(error) : resolve(bytes!)));
      };
      const abort = () =>
        done(AppError.unavailable("File creation cancelled."));
      const timer = setTimeout(
        () =>
          done(
            AppError.unavailable(
              "File creation timeout after 20 seconds. Retry when resources are available.",
            ),
          ),
        20000,
      );
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      worker.once("message", (r) =>
        r.error
          ? done(AppError.invalid(r.error))
          : r.content?.byteLength > 10 * 1024 ** 2
            ? done(AppError.invalid("Generated file exceeds 10 MB."))
            : done(undefined, Buffer.from(r.content)),
      );
      worker.once("error", () =>
        done(
          AppError.invalid(
            "The export exceeded safe resource limits or could not be generated.",
          ),
        ),
      );
      worker.once("exit", () => {
        if (!settled)
          done(
            AppError.invalid("The export worker stopped before completing."),
          );
      });
    });
    return {
      name: `${slugify(input.title, 70) || "report"}.${input.format}`,
      mime: formats[input.format],
      content,
    };
  } finally {
    active--;
  }
}

export async function storeFile(
  db: Db,
  owner: FileOwner,
  file: { name: string; mime: string; content: Buffer },
) {
  const apiOwner = !!owner.apiKeyId;
  if (!apiOwner && !owner.userId)
    throw AppError.forbidden("Generated files need an authenticated owner.");
  if (!file.content.length || file.content.length > 10 * 1024 ** 2)
    throw AppError.invalid(
      "Generated files must be nonempty and within 10 MB.",
    );
  if (
    owner.conversationId &&
    (!owner.userId ||
      !(await db.get(
        "SELECT id FROM conversations WHERE id=? AND tenant_id=? AND user_id=?",
        [owner.conversationId, owner.tenantId, owner.userId],
      )))
  )
    throw AppError.notFound("Conversation");
  return db.transaction(async () => {
    const ownerId = apiOwner ? owner.apiKeyId! : owner.userId!;
    await db.get("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", [
      `exports:${owner.tenantId}:${ownerId}`,
    ]);
    const used = await db.get<{ bytes: number }>(
      `SELECT COALESCE(SUM(octet_length(content)),0) AS bytes FROM generated_files WHERE tenant_id=? AND ${apiOwner ? "api_key_id" : "user_id"}=?`,
      [owner.tenantId, ownerId],
    );
    if (Number(used?.bytes ?? 0) + file.content.length > 100 * 1024 ** 2)
      throw AppError.invalid(
        "Generated files have reached the 100 MB owner limit. Delete old exports from Skills & Integrations.",
      );
    const id = newId("out"),
      sha256 = createHash("sha256").update(file.content).digest("hex");
    await db.run(
      "INSERT INTO generated_files(id,tenant_id,user_id,api_key_id,conversation_id,filename,mime,content,sha256,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      [
        id,
        owner.tenantId,
        apiOwner ? null : (owner.userId ?? null),
        owner.apiKeyId ?? null,
        apiOwner ? null : (owner.conversationId ?? null),
        file.name,
        file.mime,
        file.content,
        sha256,
        nowIso(),
      ],
    );
    return {
      id,
      filename: file.name,
      mime: file.mime,
      size: file.content.length,
      sha256,
      url: apiOwner ? `/v1/files/${id}` : `/api/studio/skills/files/${id}`,
    };
  });
}
