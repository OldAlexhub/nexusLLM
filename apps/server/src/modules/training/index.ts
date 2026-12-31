import { setTimeout as waitForResources } from "node:timers/promises";
import { createHash } from "node:crypto";
import { local, inside } from "../automation/schedule";
import { rules } from "../automation/plan";
import { verifyLayout } from "./integrity";
import { guardTraining } from "../evaluation/contamination";
import {
  existsSync,
  readdirSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import os from "node:os";
import { z } from "zod";
import type { AppContext } from "../../context";
import { fromJson, toJson } from "../db";
import {
  diskSpace,
  downloadVerified,
  readGguf,
  sha256OfFile,
  processMemoryBytes,
  type WorkerModel,
} from "../engine";
import type { JobContext } from "../jobs";
import { isInside } from "../nexus-adapter";
import { AppError, newId, nowIso } from "../shared";
import { can, type PlatformRole, type TenantRole } from "../security";
import baseManifest from "../../../../../workers/training/base-model.json";
import largerBaseManifest from "../../../../../workers/training/base-model-1.5b.json";
import qwen3BaseManifest from "../../../../../workers/training/base-model-qwen3-4b.json";
import { runPython, TrainingRuntime, trainingWorker } from "./runtime";
import { adapterComparisons, type AnswerReview } from "./review";
import { verifiedIdentity } from "../models/identity";
export const trainingBases = [
  baseManifest,
  largerBaseManifest,
  qwen3BaseManifest,
];
export const trainingConfigSchema = z.object({
  device: z.enum(["cpu", "cuda"]).default("cpu"),
  seed: z.number().int().min(0).max(2147483647).default(42),
  retentionWeight: z.number().min(0).max(10).default(0),
  minimumTokens: z.number().int().min(0).max(100000).optional(),
  method: z.enum(["sft", "int4", "dpo"]).optional(),
  targets: z
    .array(z.enum(["q_proj", "v_proj"]))
    .min(1)
    .max(2)
    .refine((v) => new Set(v).size === v.length)
    .optional(),
  alpha: z.number().int().min(1).max(128).optional(),
  dropout: z.number().min(0).max(0.5).optional(),
  optimizer: z.enum(["adam", "adamw"]).optional(),
  batchSize: z.number().int().min(1).max(4).optional(),
  accumulation: z.number().int().min(1).max(16).optional(),
  weightDecay: z.number().min(0).max(1).optional(),
  epochs: z.number().int().min(1).max(100).optional(),
  validateEvery: z.number().int().min(1).max(2000).optional(),
  checkpointEvery: z.number().int().min(1).max(2000).optional(),
  patience: z.number().int().min(0).max(100).optional(),
  minDelta: z.number().min(0).max(100).optional(),
  warmup: z.number().int().min(0).max(2000).optional(),
  scheduler: z.enum(["constant", "linear"]).optional(),
  clip: z.number().min(0.01).max(10).optional(),
  beta: z.number().min(0.01).max(2).optional(),
  parentId: z.string().min(1).max(128).optional(),
  vramBudgetMb: z.number().int().min(4096).max(12288).default(8192),
  rank: z.number().int().min(1).max(16).default(4),
  steps: z.number().int().min(1).max(2000).default(20),
  learningRate: z.number().min(0.000001).max(0.01).default(0.0002),
  maxLength: z.number().int().min(32).max(512).default(128),
  ramBudgetMb: z.number().int().min(2560).max(16384).default(4096),
  timeoutSeconds: z.number().int().min(60).max(7200).default(1800),
});
const recordSchema = z
  .object({
    prompt: z.string().trim().min(1).max(8000),
    response: z.string().trim().min(1).max(8000),
    rejected: z.string().trim().min(1).max(8000).optional(),
    history: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            content: z.string().trim().min(1).max(8000),
          })
          .strict(),
      )
      .max(12)
      .refine(
        (v) =>
          v.length % 2 === 0 &&
          v.every((m, i) => m.role === (i % 2 ? "assistant" : "user")),
      )
      .optional(),
    split: z.enum(["train", "validation"]).optional(),
    purpose: z.enum(["domain", "replay"]).optional(),
    source: z
      .object({
        documentId: z.string().min(1).max(100),
        version: z.number().int().positive(),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict()
      .optional(),
  })
  .strict();
type Dataset = {
  id: string;
  tenant_id: string;
  created_by: string;
  name: string;
  storage_path: string;
  sha256: string;
  train_examples: number;
  validation_examples: number;
};
type TrainingRun = {
  id: string;
  tenant_id: string;
  created_by: string;
  dataset_id: string;
  base_model_id: string;
  name: string;
  configuration: string;
  status: string;
  job_id: string;
  storage_path: string;
  metrics: string | null;
  research_archived: boolean;
  adapter_sha256: string | null;
};
type Dependencies = Pick<
  AppContext,
  "config" | "db" | "jobs" | "engine" | "models" | "audit" | "log"
>;
const sha = (data: string) => createHash("sha256").update(data).digest("hex");

export class Training {
  readonly runtime: TrainingRuntime;
  readonly gpuRuntime: TrainingRuntime;
  readonly basePath: string;
  constructor(private readonly ctx: Dependencies) {
    this.runtime = new TrainingRuntime(ctx.config.runtimeDir);
    this.gpuRuntime = new TrainingRuntime(ctx.config.runtimeDir, "cuda");
    this.basePath = join(
      ctx.config.modelsDir,
      "training-base",
      baseManifest.id,
    );
    ctx.jobs.register(
      "training.runtime.install",
      async (context) => {
        const device = z
          .enum(["cpu", "cuda"])
          .default("cpu")
          .parse(context.job.payload.device);
        await (device === "cuda" ? this.gpuRuntime : this.runtime).install(
          context,
        );
        return { ready: true };
      },
      { concurrency: 1, resumable: true },
    );
    ctx.jobs.register(
      "training.base.install",
      (context) => this.installBase(context),
      { concurrency: 1, resumable: true },
    );
    ctx.jobs.register("training.run", (context) => this.execute(context), {
      concurrency: 1,
      resumable: true,
    });
  }
  private privatePath(tenantId: string, ...segments: string[]) {
    const root = resolve(this.ctx.config.dataDir, "training"),
      path = resolve(root, tenantId, ...segments);
    if (
      !/^[a-zA-Z0-9_-]+$/.test(tenantId) ||
      !isInside(root, path) ||
      path === root
    )
      throw AppError.forbidden("Invalid private training path.");
    return path;
  }
  private async authorize(tenantId: string, by: string) {
    const row = await this.ctx.db.get<{
      platform_role: PlatformRole | null;
      role: TenantRole | null;
    }>(
      `SELECT u.platform_role,m.role FROM users u JOIN tenants t ON t.id=? AND t.status='active' LEFT JOIN memberships m ON m.user_id=u.id AND m.tenant_id=t.id WHERE u.id=? AND u.status='active'`,
      [tenantId, by],
    );
    if (!row || !can(row.platform_role, row.role, "training.manage"))
      throw AppError.forbidden(
        "The owner no longer has training permission in this workspace.",
      );
  }
  private manifest(id: string) {
    const selected = trainingBases.find((base) => base.id === id);
    if (!selected)
      throw AppError.invalid("Select a supported, pinned training base.");
    return selected;
  }
  private pathFor(id: string) {
    return join(
      this.ctx.config.modelsDir,
      "training-base",
      this.manifest(id).id,
    );
  }
  baseReady(id = baseManifest.id) {
    const manifest = this.manifest(id),
      path = this.pathFor(id);
    return (
      existsSync(join(path, "verified.json")) &&
      manifest.files.every(
        (file) =>
          existsSync(join(path, file.name)) &&
          statSync(join(path, file.name)).size === file.size,
      )
    );
  }
  private metadata(id: string) {
    try {
      const path = this.pathFor(id);
      const config = JSON.parse(
        readFileSync(join(path, "config.json"), "utf8"),
      );
      const token = JSON.parse(
        readFileSync(join(path, "tokenizer_config.json"), "utf8"),
      );
      return {
        family: config.model_type,
        layers: config.num_hidden_layers,
        heads: config.num_attention_heads,
        kvHeads: config.num_key_value_heads,
        vocabulary: config.vocab_size,
        context: config.max_position_embeddings,
        template: !!token.chat_template,
        tokenizer: token.tokenizer_class,
        tokenizerSha256: this.manifest(id).files.find(
          (x) => x.name === "tokenizer.json",
        )?.sha256,
        targets: ["q_proj", "v_proj"],
      };
    } catch {
      return null;
    }
  }
  status() {
    const bases = trainingBases.map((base) => ({
      id: base.id,
      name: base.name,
      license: base.license,
      licenseUrl: base.licenseUrl,
      revision: base.revision,
      ggufCatalogId: base.ggufCatalogId,
      downloadBytes: base.files.reduce((sum, f) => sum + f.size, 0),
      ready: this.baseReady(base.id),
      estimatedRamMb: base.estimatedRamMb,
      supportedDevices:
        base.id === qwen3BaseManifest.id ? ["cuda"] : ["cpu", "cuda"],
      minimumCpuRamMb: base.estimatedRamMb,
      researchCudaRamMb: base.id === baseManifest.id ? 2560 : 6144,
      metadata: this.baseReady(base.id) ? this.metadata(base.id) : null,
      minimumCudaRamMb: base.id === baseManifest.id ? 4096 : 6144,
      minimumVramMb: base.id === qwen3BaseManifest.id ? 10240 : 4096,
    }));
    return {
      runtime: this.runtime.describe(),
      gpuRuntime: this.gpuRuntime.describe(),
      base: bases[0],
      bases,
      supportedMethods: [
        "CPU LoRA",
        "Private SFT, continuation and DPO",
        "Experimental CUDA INT4 on Qwen2.5 0.5B",
        "Optional CUDA BF16 LoRA",
        "Approved replay with optional frozen-base KL retention",
      ],
      unsupportedMethods: ["NF4 and multi-GPU training"],
      disk: diskSpace(this.basePath),
    };
  }
  async installBase(context: JobContext) {
    const manifest = this.manifest(
        String(context.job.payload.baseId ?? baseManifest.id),
      ),
      path = this.pathFor(manifest.id),
      total = manifest.files.reduce((sum, f) => sum + f.size, 0),
      free = diskSpace(this.ctx.config.modelsDir)?.freeBytes;
    if (free === undefined || free < total + 1024 ** 3)
      throw AppError.invalid(
        `The training base needs ${Math.ceil(total / 1024 ** 2)} MB plus 1 GB of disk headroom.`,
      );
    let completeBytes = 0;
    for (const file of manifest.files) {
      await downloadVerified({
        ...file,
        dest: join(path, file.name),
        signal: context.signal,
        onProgress: (p) =>
          context.progress({
            phase: "downloading training base",
            receivedBytes: completeBytes + p.receivedBytes,
            totalBytes: total,
            file: file.name,
          }),
      });
      completeBytes += file.size;
    }
    writeFileSync(
      join(path, "verified.json"),
      toJson({
        revision: manifest.revision,
        verifiedAt: nowIso(),
        files: manifest.files.map((f) => ({
          name: f.name,
          sha256: f.sha256,
          size: f.size,
        })),
      }),
    );
    return { ready: true };
  }
  async addDataset(
    tenantId: string,
    by: string,
    name: string,
    jsonl: string,
    approved: boolean,
  ) {
    await this.authorize(tenantId, by);
    if (!approved)
      throw AppError.invalid(
        "Confirm that these are approved examples you are authorized to use for training.",
      );
    if (Buffer.byteLength(jsonl) > 8 * 1024 ** 2)
      throw AppError.invalid("Training datasets must be smaller than 8 MB.");
    const lines = jsonl.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length < 6 || lines.length > 10000)
      throw AppError.invalid("Provide 6 to 10,000 JSONL examples.");
    const seen = new Set<string>();
    let rows = lines.map((line, index) => {
      let raw;
      try {
        raw = JSON.parse(line);
      } catch {
        throw AppError.invalid(`Line ${index + 1} is not valid JSON.`);
      }
      const parsed = recordSchema.safeParse(raw);
      if (!parsed.success)
        throw AppError.invalid(
          `Line ${index + 1} needs prompt, response, an optional train/validation split and an optional domain/replay purpose.`,
        );
      const key = parsed.data.prompt.toLowerCase().replace(/\s+/g, " ");
      if (seen.has(key))
        throw AppError.invalid(
          `Line ${index + 1} repeats an earlier prompt. Remove duplicates before splitting.`,
        );
      seen.add(key);
      return parsed.data;
    });
    await guardTraining(this.ctx.db, tenantId, rows);
    const sources = new Map(
      rows
        .filter((row) => row.source)
        .map((row) => [JSON.stringify(row.source), row.source!]),
    );
    if (sources.size > 200)
      throw AppError.invalid(
        "Review at most 200 distinct document versions per dataset.",
      );
    if (rows.some((row) => row.split) && rows.some((row) => !row.split))
      throw AppError.invalid(
        "Either label every example's split or let the application split all examples.",
      );
    if (!rows[0]?.split) {
      rows = rows.sort((a, b) => sha(a.prompt).localeCompare(sha(b.prompt)));
      const validation = Math.max(2, Math.floor(rows.length * 0.2));
      rows = rows.map((row, index) => ({
        ...row,
        split: index < validation ? "validation" : "train",
      }));
    }
    const train = rows.filter((r) => r.split === "train").length,
      validation = rows.length - train;
    if (train < 2 || validation < 2)
      throw AppError.invalid(
        "Keep at least two examples in each training and held-out split.",
      );
    const id = newId("data"),
      path = this.privatePath(tenantId, "datasets", `${id}.jsonl`),
      text = rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
    try {
      return await this.ctx.db.transaction(async () => {
        await this.authorize(tenantId, by);
        for (const source of [...sources.values()].sort((a, b) =>
          a.documentId.localeCompare(b.documentId),
        )) {
          const current = await this.ctx.db.get(
            "SELECT id FROM documents WHERE id=? AND tenant_id=? AND version=? AND sha256=? AND status='indexed' AND (expires_at IS NULL OR expires_at>?) FOR SHARE",
            [
              source.documentId,
              tenantId,
              source.version,
              source.sha256,
              nowIso(),
            ],
          );
          if (!current)
            throw AppError.conflict(
              "A reviewed source document changed, expired or is unavailable in this workspace. Review its current version before saving the dataset.",
            );
        }
        mkdirSync(resolve(path, ".."), { recursive: true });
        writeFileSync(path, text, { mode: 0o600 });
        await this.ctx.db.run(
          "INSERT INTO training_datasets (id,tenant_id,created_by,name,storage_path,sha256,train_examples,validation_examples,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
          [
            id,
            tenantId,
            by,
            name,
            path,
            sha(text),
            train,
            validation,
            nowIso(),
          ],
        );
        await this.ctx.audit.record({
          tenantId,
          actor: { type: "user", id: by },
          action: "training.dataset.approve",
          target: { type: "dataset", id },
          details: {
            trainExamples: train,
            validationExamples: validation,
            sha256: sha(text),
          },
        });
        return { id, trainExamples: train, validationExamples: validation };
      });
    } catch (error) {
      rmSync(path, { force: true });
      throw error;
    }
  }
  async assertUsable(
    tenant: string,
    owner: string,
    dataset: string,
    parent?: string,
  ) {
    const blocked = await this.ctx.db.get<{ blocked: string }>(
      `WITH RECURSIVE ancestry(dataset,parent,archived) AS (
      SELECT ?::text,?::text,false UNION SELECT r.dataset_id,r.configuration::jsonb->>'parentId',r.research_archived FROM training_runs r
      JOIN ancestry a ON a.parent=r.id WHERE tenant_id=? AND created_by=?
    ) SELECT coalesce(blocked,'Ancestor archived') blocked FROM ancestry LEFT JOIN training_snapshots USING(dataset) WHERE blocked IS NOT NULL OR archived LIMIT 1`,
      [dataset, parent ?? null, tenant, owner],
    );
    if (blocked)
      throw AppError.forbidden(
        "Training artifact quarantined. " + blocked.blocked,
      );
  }
  private async checkProtected(tenantId: string, data: Dataset) {
    const content = readFileSync(data.storage_path, "utf8");
    if (sha(content) !== data.sha256)
      throw AppError.invalid("The approved dataset checksum changed.");
    const rows = content
      .trim()
      .split(/\r?\n/)
      .map((line) => recordSchema.parse(JSON.parse(line)));
    await guardTraining(this.ctx.db, tenantId, rows);
  }
  async storage(t: string, u: string) {
    const list = await this.ctx.db.all<{
      storage_path: string;
      status: string;
    }>(
      "SELECT storage_path,status FROM training_runs WHERE tenant_id=? AND created_by=? ORDER BY created_at DESC LIMIT 100",
      [t, u],
    );
    const totals: Record<string, number> = {};
    for (const row of list) {
      const path = row.storage_path;
      if (
        !isInside(this.privatePath(t, "runs"), path) ||
        !existsSync(path) ||
        lstatSync(path).isSymbolicLink()
      )
        continue;
      for (const file of readdirSync(path, { withFileTypes: true })) {
        if (!file.isFile()) continue;
        const group = file.name.endsWith(".part")
          ? "temporary"
          : file.name.startsWith("optimizer")
            ? "optimizer"
            : file.name.startsWith("checkpoint")
              ? "checkpoint"
              : file.name.startsWith("adapter")
                ? "adapter"
                : "logs";
        totals[group] =
          (totals[group] ?? 0) +
          (statSync(join(path, file.name), { throwIfNoEntry: false })?.size ??
            0);
      }
    }
    return totals;
  }
  async archive(t: string, u: string, id: string) {
    await this.authorize(t,u);
    if(await this.ctx.db.get("SELECT 1 FROM evolution_runs r, jsonb_array_elements(r.plan->'arms') a WHERE r.tenant_id=? AND r.user_id=? AND a->'ref'->>'adapterId'=? AND r.state IN ('active','historical','canary','checking','queued','running','shadow','approved') LIMIT 1",[t,u,id]))
      throw AppError.conflict("This adapter is required by evaluation or recovery.");
    const r = await this.owned(t, id, u);
    if (
      !JSON.parse(r.configuration).method ||
      !["failed", "trained", "cancelled"].includes(r.status) ||
      (await this.ctx.jobs.get(r.job_id))?.status === "running"
    )
      throw AppError.invalid(
        "Only stopped research artifacts can be archived.",
      );
    const result = await this.ctx.db.run(
      "UPDATE training_runs SET research_archived=true WHERE id=? AND status=? AND NOT research_archived",
      [r.id, r.status],
    );
    if (!result.changes) throw AppError.conflict("Refresh before archiving.");
    if (!lstatSync(r.storage_path).isSymbolicLink())
      for (const file of readdirSync(r.storage_path, { withFileTypes: true })) {
        if (file.isFile() && file.name.endsWith(".part"))
          rmSync(join(r.storage_path, file.name), { force: true });
      }
    await this.ctx.audit.record({
      tenantId: t,
      actor: { type: "user", id: u },
      action: "training.archived",
      target: { type: "training", id },
      details: { status: r.status },
    });
    return { ok: true };
  }
  async pack(t: string, u: string, id: string) {
    await this.authorize(t, u);
    const r = await this.owned(t, id, u);
    const c = trainingConfigSchema.parse(JSON.parse(r.configuration));
    if (!c.method || r.status !== "trained")
      throw AppError.invalid(
        "Only completed research adapters can be transferred.",
      );
    const m = JSON.parse(r.metrics!);
    const artifact = await this.evaluationModel(t, id, r.base_model_id, u);
    if (m.adapterBytes > 32 * 1048576)
      throw AppError.invalid("Transfer limit is 32 MiB.");
    const gguf = readFileSync(join(r.storage_path, "adapter.gguf")).toString(
      "base64",
    );
    await this.ctx.audit.record({
      tenantId: t,
      actor: { type: "user", id: u },
      action: "training.export",
      target: { type: "training", id },
      details: { sha: artifact.sha256 },
    });
    return {
      format: 1,
      origin: id,
      base: m.deploymentSha256,
      revision: m.baseRevision,
      dataset: m.datasetSha256,
      method: c.method,
      rank: c.rank,
      alpha: c.alpha ?? c.rank * 2,
      targets: c.targets ?? ["q_proj", "v_proj"],
      sha: artifact.sha256,
      gguf,
    };
  }
  // Transferred bytes are never passed to a native inference runtime.
  async receive(t: string, u: string, baseId: string, value: unknown) {
    await this.authorize(t, u);
    const digest = z.string().regex(/^[0-9a-f]{64}$/);
    const { gguf, ...m } = z
      .object({
        format: z.literal(1),
        origin: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
        base: digest,
        revision: z.string().regex(/^[0-9a-f]{40}$/),
        dataset: digest,
        method: z.enum(["sft", "dpo", "int4"]),
        rank: z.number().int().min(1).max(16),
        alpha: z.number().int().min(1).max(128),
        targets: z
          .array(z.enum(["q_proj", "v_proj"]))
          .min(1)
          .max(2),
        sha: digest,
        gguf: z.string().max(45 * 1048576),
      })
      .strict()
      .parse(value);
    const base = await this.ctx.models.require(baseId),
      manifest = trainingBases.find((x) => x.ggufCatalogId === base.catalogId);
    if (
      !manifest ||
      !base.licenseVerified ||
      manifest.revision !== m.revision ||
      (await verifiedIdentity(base, AbortSignal.timeout(60000)))?.sha256 !==
        m.base
    )
      throw AppError.invalid(
        "Bundle requires the identical verified deployment and revision.",
      );
    const bytes = Buffer.from(gguf, "base64");
    if (
      bytes.length > 32 * 1048576 ||
      createHash("sha256").update(bytes).digest("hex") !== m.sha
    )
      throw AppError.invalid("Bundle size or checksum mismatch.");
    const id = newId("import"),
      dir = this.privatePath(t, "quarantine"),
      file = join(dir, id + ".gguf");
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, bytes, { flag: "wx" });
    try {
      verifyLayout(readGguf(file), bytes.length, manifest, m);
      await this.ctx.db.run(
        "INSERT INTO training_imports VALUES(?,?,?,?,?,?::jsonb,?,?)",
        [id, t, u, baseId, m.sha, JSON.stringify(m), bytes.length, Date.now()],
      );
    } catch (e) {
      rmSync(file, { force: true });
      throw e;
    }
    return { id, status: "quarantined" };
  }
  async inspect(t: string, u: string, id: string) {
    await this.authorize(t, u);
    const d = await this.ctx.db.get<Dataset>(
      "SELECT * FROM training_datasets WHERE id=? AND tenant_id=? AND created_by=?",
      [id, t, u],
    );
    if (!d || !isInside(this.privatePath(t), d.storage_path))
      throw AppError.notFound("Dataset");
    await this.assertUsable(t, u, id);
    await this.checkProtected(t, d);
    return readFileSync(d.storage_path, "utf8")
      .trim()
      .split("\n")
      .map((line) => recordSchema.parse(JSON.parse(line)));
  }
  async datasets(tenantId: string, by: string) {
    return this.ctx.db.all(
      "SELECT id,name,sha256,train_examples,validation_examples,created_at FROM training_datasets WHERE tenant_id=? AND created_by=? ORDER BY created_at DESC",
      [tenantId, by],
    );
  }
  async list(tenantId: string, by: string) {
    return (
      await this.ctx.db.all<TrainingRun & { progress: string }>(
        "SELECT r.*,j.progress FROM training_runs r LEFT JOIN jobs j ON j.id=r.job_id WHERE r.tenant_id=? AND r.created_by=? ORDER BY r.created_at DESC LIMIT 100",
        [tenantId, by],
      )
    ).map(({ storage_path, ...row }) => ({
      ...row,
      configuration: fromJson(row.configuration, {}),
      metrics: fromJson<unknown>(row.metrics, null),
      progress: fromJson(row.progress, {}),
    }));
  }
  async approved(tenantId: string) {
    return this.ctx.db.all(
      "SELECT id,name,base_model_id,approved_at FROM training_runs WHERE tenant_id=? AND status='approved' ORDER BY approved_at DESC",
      [tenantId],
    );
  }
  async candidates(tenantId: string, by: string) {
    await this.authorize(tenantId, by);
    return this.ctx.db.all<{ id: string; name: string; base_model_id: string }>(
      "SELECT id,name,base_model_id FROM training_runs WHERE tenant_id=? AND created_by=? AND status='trained' ORDER BY updated_at DESC LIMIT 100",
      [tenantId, by],
    );
  }
  async review(tenantId: string, id: string, by: string) {
    await this.authorize(tenantId, by);
    const run = await this.owned(tenantId, id, by);
    const base = await this.ctx.models.require(run.base_model_id);
    const rows = await this.ctx.db.all<{
      id: string;
      name: string;
      targets: string;
      results: string;
      cases: string;
      sha256: string;
    }>(
      `SELECT r.id,s.name,r.targets,r.results,s.cases,s.sha256 FROM evaluation_runs r
       JOIN evaluation_suites s ON s.id=r.suite_id AND s.tenant_id=r.tenant_id AND s.created_by=r.created_by
       WHERE r.lab_config IS NULL AND r.tenant_id=? AND r.created_by=? AND r.status='succeeded'
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(r.targets::jsonb) t WHERE t->'config'->>'adapterId'=?)
       ORDER BY r.created_at DESC,r.id DESC LIMIT 100`,
      [tenantId, by, id],
    );
    const comparisons = rows.flatMap((row) =>
      adapterComparisons(row, {
        adapterId: id,
        adapterSha256: run.adapter_sha256,
        baseId: base.id,
        baseSha256: base.sha256,
        fileSize: base.fileSize,
      }),
    );
    const evidence = {
      adapterId: id,
      adapterSha256: run.adapter_sha256,
      baseId: base.id,
      baseSha256: base.sha256,
      fileSize: base.fileSize,
      comparisons,
    };
    return { ...evidence, token: sha(toJson(evidence)) };
  }
  private async lockQueue(tenantId: string) {
    await this.ctx.db.get(
      "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
      ["training:installation"],
    );
    if (
      await this.ctx.db.get(
        "SELECT id FROM jobs WHERE type IN ('training.runtime.install','training.base.install') AND status IN ('queued','running') LIMIT 1",
      )
    )
      throw AppError.conflict(
        "Wait for the training installation to finish before starting or resuming a run.",
      );
    await this.ctx.db.get(
      "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
      [`training:${tenantId}`],
    );
    if (
      await this.ctx.db.get(
        "SELECT id FROM training_runs WHERE tenant_id=? AND status IN ('queued','running') LIMIT 1",
        [tenantId],
      )
    )
      throw AppError.conflict(
        "This workspace already has a training job queued or running.",
      );
  }
  async queueInstallation(
    component: "runtime" | "base",
    input: Record<string, unknown>,
    by: string,
  ) {
    const user = await this.ctx.db.get<{ platform_role: PlatformRole }>(
      "SELECT platform_role FROM users WHERE id=? AND status='active'",
      [by],
    );
    if (!user || !can(user.platform_role, null, "models.manage"))
      throw AppError.forbidden(
        "Training installation requires a platform administrator.",
      );
    const payload =
      component === "runtime"
        ? { device: z.enum(["cpu", "cuda"]).default("cpu").parse(input.device) }
        : { baseId: this.manifest(String(input.baseId ?? baseManifest.id)).id };
    return this.ctx.db.transaction(async () => {
      await this.ctx.db.get(
        "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
        ["training:installation"],
      );
      if (
        await this.ctx.db.get(
          "SELECT id FROM jobs WHERE type='training.run' AND status IN ('queued','running') LIMIT 1",
        )
      )
        throw AppError.conflict(
          "Wait for active training to finish before installing or updating its runtime or weights.",
        );
      const type = `training.${component}.install`,
        existing = await this.ctx.jobs.list({ type, active: true });
      const matching = existing.find((job) =>
        Object.entries(payload).every(
          ([key, value]) => job.payload[key] === value,
        ),
      );
      return (
        matching ??
        this.ctx.jobs.enqueue(
          type,
          component === "runtime"
            ? "Install selected training runtime"
            : "Download verified training base",
          payload,
          { createdBy: by },
        )
      );
    });
  }
  private async parent(
    t: string,
    u: string,
    base: string,
    c: z.infer<typeof trainingConfigSchema>,
  ) {
    if (!c.parentId) return {};
    const p = await this.owned(t, c.parentId, u),
      prev = trainingConfigSchema.parse(JSON.parse(p.configuration));
    const parentSha = JSON.parse(p.metrics || "{}").tensorSha256;
    if (
      !parentSha ||
      p.status !== "trained" ||
      p.base_model_id !== base ||
      prev.method !== "sft" ||
      c.method !== "sft" ||
      prev.rank !== c.rank ||
      (prev.alpha ?? prev.rank * 2) !== (c.alpha ?? c.rank * 2) ||
      String(prev.targets ?? ["q_proj", "v_proj"]) !==
        String(c.targets ?? ["q_proj", "v_proj"])
    )
      throw AppError.invalid(
        "Select a private trained SFT parent with matching base, rank, targets and alpha.",
      );
    await this.evaluationModel(t, p.id, base, u);
    const parentPath = join(p.storage_path, "adapter_model.safetensors");
    if ((await sha256OfFile(parentPath)) !== parentSha)
      throw AppError.conflict("Parent tensor checksum changed.");
    return { parentSha, parentPath };
  }
  async create(
    tenantId: string,
    by: string,
    input: {
      name: string;
      datasetId: string;
      baseModelId: string;
      configuration: unknown;
    },
  ) {
    await this.authorize(tenantId, by);
    const config = trainingConfigSchema.parse(input.configuration);
    // Older clients only send these fields. Every advanced configuration stays in research.
    const legacy = new Set([
      "device",
      "seed",
      "retentionWeight",
      "vramBudgetMb",
      "rank",
      "steps",
      "learningRate",
      "maxLength",
      "ramBudgetMb",
      "timeoutSeconds",
    ]);
    if (Object.keys(config).some((k) => !legacy.has(k)))
      config.method ??= "sft";
    const data = await this.ctx.db.get<Dataset>(
      "SELECT * FROM training_datasets WHERE id=? AND tenant_id=? AND created_by=?",
      [input.datasetId, tenantId, by],
    );
    if (!data) throw AppError.notFound("Training dataset");
    await this.assertUsable(tenantId, by, data.id, config.parentId);
    if (
      !config.method &&
      (config.parentId ||
        (await this.ctx.db.get(
          "SELECT dataset FROM training_snapshots WHERE dataset=?",
          [data.id],
        )))
    )
      throw AppError.invalid(
        "Use a research method for continuous learning datasets.",
      );
    const base = await this.ctx.models.require(input.baseModelId);
    const manifest = trainingBases.find(
      (m) => m.ggufCatalogId === base.catalogId,
    );
    if (!manifest || !base.licenseVerified)
      throw AppError.invalid(
        "Select a verified supported Qwen2.5 or Qwen3 training deployment base.",
      );
    const runtime = config.device === "cuda" ? this.gpuRuntime : this.runtime;
    if (!runtime.describe().ready || !this.baseReady(manifest.id))
      throw AppError.unavailable(
        "Install the selected training runtime and matching verified training base first.",
      );
    if (manifest.id === qwen3BaseManifest.id && config.device !== "cuda")
      throw AppError.invalid(
        "Qwen3 4B training requires the optional CUDA runtime. CPU training supports the smaller Qwen2.5 bases.",
      );
    if (manifest.id === qwen3BaseManifest.id && config.vramBudgetMb < 10240)
      throw AppError.invalid(
        "Qwen3 4B requires at least 10240 MB of GPU memory budget, plus the device reserve.",
      );
    if (
      config.method === "int4" &&
      (config.device !== "cuda" || manifest.id !== baseManifest.id)
    )
      throw AppError.invalid(
        "INT4 requires Qwen2.5 0.5B CUDA. Use standard SFT otherwise.",
      );
    if (config.method === "dpo" && (config.retentionWeight || config.parentId))
      throw AppError.invalid("DPO needs a fresh reference without KL replay.");
    await this.parent(tenantId, by, base.id, config);
    const minimumRam =
      config.device === "cuda"
        ? manifest.id === baseManifest.id
          ? config.method
            ? 2560
            : 4096
          : 6144
        : manifest.estimatedRamMb;
    if (config.ramBudgetMb < minimumRam)
      throw AppError.invalid(
        `This model and device require at least ${minimumRam} MB of host RAM budget, plus the system reserve.`,
      );
    await this.checkProtected(tenantId, data);
    if (config.method === "dpo")
      for (const line of readFileSync(data.storage_path, "utf8")
        .trim()
        .split("\n")) {
        const r = recordSchema.parse(JSON.parse(line));
        if (r.split === "train" && (!r.rejected || r.rejected === r.response))
          throw AppError.invalid(
            "Every DPO training example needs distinct chosen and rejected answers.",
          );
      }
    if (config.retentionWeight > 0) {
      const content = readFileSync(data.storage_path, "utf8");
      if (sha(content) !== data.sha256)
        throw AppError.invalid("The approved dataset checksum changed.");
      if (
        !content
          .trim()
          .split(/\r?\n/)
          .some((line) => {
            const row = recordSchema.parse(JSON.parse(line));
            return row.split === "train" && row.purpose === "replay";
          })
      )
        throw AppError.invalid(
          "Retention regularization requires approved training examples marked with purpose replay.",
        );
    }
    return this.ctx.db.transaction(async () => {
      await this.lockQueue(tenantId);
      const id = newId("train"),
        path = this.privatePath(tenantId, "runs", id),
        now = nowIso();
      mkdirSync(path, { recursive: true });
      await this.ctx.db.run(
        "INSERT INTO training_runs (id,tenant_id,created_by,dataset_id,base_model_id,name,configuration,storage_path,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [
          id,
          tenantId,
          by,
          data.id,
          base.id,
          input.name,
          toJson(config),
          path,
          now,
          now,
        ],
      );
      const job = await this.ctx.jobs.enqueue(
        "training.run",
        `Train ${input.name}`,
        { runId: id },
        { tenantId, createdBy: by },
      );
      await this.ctx.db.run("UPDATE training_runs SET job_id=? WHERE id=?", [
        job.id,
        id,
      ]);
      return { id };
    });
  }
  private async owned(tenantId: string, id: string, by: string) {
    const row = await this.ctx.db.get<TrainingRun>(
      "SELECT * FROM training_runs WHERE id=? AND tenant_id=? AND created_by=?",
      [id, tenantId, by],
    );
    if (!row) throw AppError.notFound("Training run");
    if (!isInside(this.privatePath(tenantId), row.storage_path))
      throw AppError.forbidden("Invalid training storage path.");
    return row;
  }
  async pause(t: string, u: string, id: string) {
    await this.authorize(t, u);
    const r = await this.owned(t, id, u);
    if (r.status !== "running" || !JSON.parse(r.configuration).method)
      throw AppError.invalid(
        "Only running research experiments support a checkpoint pause.",
      );
    writeFileSync(join(r.storage_path, "pause.requested"), "pause");
    return { ok: true };
  }
  async cancel(tenantId: string, id: string, by: string) {
    await this.authorize(tenantId, by);
    const run = await this.owned(tenantId, id, by);
    const cancelled = await this.ctx.db.run(
      "UPDATE training_runs SET status='cancelled',updated_at=? WHERE id=? AND status IN ('queued','running')",
      [nowIso(), id],
    );
    if (!cancelled.changes)
      throw AppError.conflict(
        "Only queued or running training can be cancelled.",
      );
    writeFileSync(join(run.storage_path, "cancel.requested"), "cancel");
    await this.ctx.jobs.cancel(run.job_id, tenantId);
  }
  async retry(tenantId: string, id: string, by: string) {
    await this.authorize(tenantId, by);
    return this.ctx.db.transaction(async () => {
      await this.lockQueue(tenantId);
      await this.ctx.db.get(
        "SELECT id FROM training_runs WHERE id=? AND tenant_id=? AND created_by=? FOR UPDATE",
        [id, tenantId, by],
      );
      const run = await this.owned(tenantId, id, by);
      await this.assertUsable(
        tenantId,
        by,
        run.dataset_id,
        JSON.parse(run.configuration).parentId,
      );
      if (run.research_archived)
        throw AppError.forbidden("Research artifact archived.");
      if (!["failed", "cancelled"].includes(run.status))
        throw AppError.conflict("Only interrupted training can be resumed.");
      const previous = await this.ctx.jobs.get(run.job_id);
      if (previous?.status === "running")
        throw AppError.conflict(
          "The previous worker is still stopping. Resume after it releases its job.",
        );
      for (const marker of ["cancel.requested", "pause.requested"])
        rmSync(join(run.storage_path, marker), { force: true });
      const job = await this.ctx.jobs.enqueue(
        "training.run",
        `Resume ${run.name}`,
        { runId: id },
        { tenantId, createdBy: by },
      );
      await this.ctx.db.run(
        "UPDATE training_runs SET status='queued',job_id=?,error=NULL,updated_at=? WHERE id=?",
        [job.id, nowIso(), id],
      );
      return { id };
    });
  }
  async approve(
    tenantId: string,
    id: string,
    by: string,
    acceptRegression: boolean,
    answerReview?: AnswerReview,
  ) {
    await this.authorize(tenantId, by);
    const run = await this.owned(tenantId, id, by);
    if (JSON.parse(run.configuration).method)
      throw AppError.forbidden(
        "Research candidates are isolated pending independent competition.",
      );
    if (run.status !== "trained")
      throw AppError.conflict(
        "A completed training run is required before approval.",
      );
    const metrics = fromJson<{
      validationDelta: number;
      validationExamples: number;
      adapterNorm: number;
    } | null>(run.metrics, null);
    if (
      !metrics ||
      metrics.validationExamples < 2 ||
      !Number.isFinite(metrics.validationDelta) ||
      !(metrics.adapterNorm > 0)
    )
      throw AppError.invalid(
        "The adapter does not have valid training and held-out evaluation evidence.",
      );
    if (metrics.validationDelta > 0 && !acceptRegression)
      throw AppError.conflict(
        "Held-out loss worsened. Explicitly accept that regression to approve this adapter.",
      );
    await this.ctx.db.transaction(async () => {
      await this.ctx.db.get(
        "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
        [`evaluation:${tenantId}:${by}`],
      );
      const quality = await this.review(tenantId, id, by);
      if (!answerReview || answerReview.token !== quality.token)
        throw AppError.conflict(
          "Review the current answer comparisons before approval.",
        );
      if (!quality.comparisons.length && !answerReview.acceptUnevaluated)
        throw AppError.conflict(
          "Answer quality has not been evaluated. Explicitly acknowledge this before approval.",
        );
      if (
        quality.comparisons.some((c) => c.regressed > 0) &&
        !answerReview.acceptRegression
      )
        throw AppError.conflict(
          "Some previously passing answers regressed. Explicitly accept the answer regressions before approval.",
        );
      if (quality.comparisons.length) {
        const identity = await verifiedIdentity(
          await this.ctx.models.require(run.base_model_id),
          AbortSignal.timeout(60000),
        );
        if (
          !identity ||
          identity.sha256 !== quality.baseSha256 ||
          identity.fileSize !== quality.fileSize
        )
          throw AppError.conflict(
            "The reviewed base model changed. Review the current answer comparisons before approval.",
          );
      }
      if (
        (await sha256OfFile(join(run.storage_path, "adapter.gguf"))) !==
        run.adapter_sha256
      )
        throw AppError.invalid(
          "The adapter checksum changed; approval was refused.",
        );
      await this.authorize(tenantId, by);
      const approved = await this.ctx.db.run(
        "UPDATE training_runs SET status='approved',approved_by=?,approved_at=?,updated_at=? WHERE id=? AND status='trained'",
        [by, nowIso(), nowIso(), id],
      );
      if (!approved.changes)
        throw AppError.conflict("This adapter has already been reviewed.");
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "user", id: by },
        action: "training.adapter.approve",
        target: { type: "adapter", id },
        details: {
          acceptRegression,
          sha256: run.adapter_sha256,
          answerReview,
          comparisons: quality.comparisons.map(
            ({ cases, ...summary }) => summary,
          ),
        },
      });
    });
  }
  async workerModel(
    tenantId: string,
    adapterId: string,
    baseId: string,
  ): Promise<WorkerModel> {
    const run = await this.ctx.db.get<TrainingRun>(
      "SELECT * FROM training_runs WHERE id=? AND tenant_id=? AND status='approved'",
      [adapterId, tenantId],
    );
    if (!run || run.base_model_id !== baseId)
      throw AppError.forbidden(
        "This adapter is not approved for the selected workspace and base model.",
      );
    return this.adapterModel(tenantId, run, baseId);
  }
  /** Evaluation only: a trained candidate remains private to its authorized creator. */
  async evaluationModel(
    tenantId: string,
    adapterId: string,
    baseId: string,
    by: string,
    expectedSha256?: string,
  ) {
    const run = await this.ctx.db.get<TrainingRun>(
      "SELECT * FROM training_runs WHERE id=? AND tenant_id=? AND status IN ('trained','approved')",
      [adapterId, tenantId],
    );
    if (!run || run.base_model_id !== baseId)
      throw AppError.forbidden("This adapter is unavailable for evaluation.");
    if (run.research_archived)
      throw AppError.forbidden("Research artifact archived.");
    if (run.status === "trained") {
      await this.authorize(tenantId, by);
      if (run.created_by !== by)
        throw AppError.forbidden(
          "Only the creator may evaluate an unapproved adapter.",
        );
    }
    if (JSON.parse(run.configuration).method) {
      await this.assertUsable(
        tenantId,
        by,
        run.dataset_id,
        JSON.parse(run.configuration).parentId,
      );
      const identity = await verifiedIdentity(
        await this.ctx.models.require(baseId),
        AbortSignal.timeout(60000),
      );
      if (
        !identity ||
        identity.sha256 !== JSON.parse(run.metrics || "{}").deploymentSha256
      )
        throw AppError.conflict(
          "The inference base changed. Evaluation blocked.",
        );
    }
    if (expectedSha256 && expectedSha256 !== run.adapter_sha256)
      throw AppError.conflict(
        "The evaluated adapter changed. Create a new evaluation.",
      );
    const model = await this.adapterModel(tenantId, run, baseId);
    return { model, sha256: run.adapter_sha256! };
  }
  private async adapterModel(
    tenantId: string,
    run: TrainingRun,
    baseId: string,
  ): Promise<WorkerModel> {
    const adapter = join(run.storage_path, "adapter.gguf");
    if (!isInside(this.privatePath(tenantId), adapter) || !existsSync(adapter))
      throw AppError.unavailable(
        "The adapter is missing from private storage.",
      );
    if ((await sha256OfFile(adapter)) !== run.adapter_sha256)
      throw AppError.unavailable(
        "The adapter checksum changed; inference was refused.",
      );
    const base = await this.ctx.models.require(baseId);
    return {
      ...this.ctx.models.workerModel(base),
      id: `${base.id}:${tenantId}:${run.id}:${run.adapter_sha256}`,
      baseModelId: base.id,
      adapterPath: adapter,
    };
  }
  private async execute(context: JobContext) {
    const tenantId = context.job.tenantId,
      by = context.job.createdBy;
    if (!tenantId || !by)
      throw AppError.forbidden("Training requires a workspace and owner.");
    const run = await this.owned(
      tenantId,
      String(context.job.payload.runId),
      by,
    );
    if (
      !["queued", "running"].includes(run.status) ||
      run.job_id !== context.job.id
    )
      return { skipped: true };
    const config = trainingConfigSchema.parse(fromJson(run.configuration, {})),
      data = await this.ctx.db.get<Dataset>(
        "SELECT * FROM training_datasets WHERE id=? AND tenant_id=? AND created_by=?",
        [run.dataset_id, tenantId, by],
      );
    if (!data) throw AppError.notFound("Training dataset");
    const budget = await this.ctx.engine.budget();
    let releaseBudget = () => {},
      monitor: NodeJS.Timeout | undefined;
    const guard = new AbortController(),
      signal = AbortSignal.any([
        guard.signal,
        context.signal,
        AbortSignal.timeout((config.timeoutSeconds + 30) * 1000),
      ]);
    let failure: string | null = null;
    try {
      const claimed = await this.ctx.db.run(
        "UPDATE training_runs SET status='running',error=NULL,updated_at=? WHERE id=? AND job_id=? AND EXISTS (SELECT 1 FROM jobs WHERE id=? AND run_owner=? AND status='running')",
        [
          nowIso(),
          run.id,
          context.job.id,
          context.job.id,
          this.ctx.jobs.instanceId,
        ],
      );
      if (!claimed.changes) return { skipped: true };
      await this.authorize(tenantId, by);
      await this.checkProtected(tenantId, data);
      const base = await this.ctx.models.require(run.base_model_id),
        manifest = trainingBases.find(
          (m) => m.ggufCatalogId === base.catalogId,
        ),
        runtime = config.device === "cuda" ? this.gpuRuntime : this.runtime;
      if (!manifest || !base.licenseVerified || !runtime.describe().ready)
        throw AppError.unavailable(
          "The selected verified training base or runtime is unavailable.",
        );
      const program = config.method
        ? await this.ctx.db.get<{ enabled: boolean; mode: string }>(
            "SELECT p.enabled,p.spec->>'mode' AS mode FROM training_trials x JOIN training_programs p ON x.program=p.id WHERE x.run=?",
            [run.id],
          )
        : undefined;
      const checkWindow = async () => {
        if (program?.mode !== "scheduled") return;
        const settings = await this.ctx.db.get<{ policy: unknown }>(
          "SELECT policy FROM assignment_settings WHERE tenant_id=? AND user_id=? AND scope=''",
          [tenantId, by],
        );
        const r = rules.parse(settings?.policy ?? {});
        return inside(
          local(Date.now(), r.zone).time,
          r.night.start,
          r.night.end,
        )
          ? undefined
          : r.night.after;
      };
      if (program && (await checkWindow()))
        throw AppError.unavailable(
          "Scheduled window closed before training. Resume in the next window.",
        );
      const deployment = config.method
        ? await verifiedIdentity(base, signal)
        : null;
      if (config.method && !deployment)
        throw AppError.invalid("A verified deployment base is required.");
      await this.assertUsable(tenantId, by, data.id, config.parentId);
      const basePath = this.pathFor(manifest.id);
      // Let the shared engine reclaim idle workers before declaring pressure.
      // ReserveExternal still checks the application limit and the OS floor.
      const admissionDeadline = Date.now() + 20000;
      for (;;) {
        signal.throwIfAborted();
        try {
          releaseBudget = await this.ctx.engine.reserveExternal(
            config.ramBudgetMb * 1024 ** 2,
          );
          break;
        } catch (e) {
          if (!(e instanceof Error) || !e.message.includes("memory budget"))
            throw e;
          if (Date.now() >= admissionDeadline)
            throw AppError.unavailable(
              "Insufficient RAM after waiting for the training budget. Reduce other workloads before retrying.",
            );
          context.progress({
            phase: "waiting for memory",
            requiredMb: config.ramBudgetMb,
            freeMb: Math.floor(os.freemem() / 1048576),
          });
          await waitForResources(1000, undefined, { signal });
        }
      }
      await this.authorize(tenantId, by);
      await this.assertUsable(tenantId, by, data.id, config.parentId);
      if (program && (await checkWindow()))
        throw AppError.unavailable(
          "Training window closed while waiting for memory.",
        );
      let verifiedFiles = 0;
      for (const file of manifest.files) {
        signal.throwIfAborted();
        context.progress({
          phase: "verifying base weights",
          file: file.name,
          verifiedFiles,
          totalFiles: manifest.files.length,
        });
        if (
          (await sha256OfFile(join(basePath, file.name), signal)) !==
          file.sha256
        )
          throw AppError.invalid(
            "The training base checksum changed. Reinstall its verified files.",
          );
        verifiedFiles++;
      }
      const request = {
        ...config,
        ...(await this.parent(tenantId, by, base.id, config)),
        threads: Math.min(4, budget.threads),
        basePath,
        datasetPath: data.storage_path,
        datasetSha256: data.sha256,
        outputPath: run.storage_path,
        baseRepo: manifest.repo,
        baseRevision: manifest.revision,
      };
      const file = join(run.storage_path, "request.json");
      writeFileSync(file, toJson(request), { mode: 0o600 });
      const history: Record<string, unknown>[] = [];
      await runPython(runtime.python, [trainingWorker, file], {
        signal,
        env:
          config.device === "cuda"
            ? { NXLLM_TRAINING_DEVICE: "cuda", CUDA_VISIBLE_DEVICES: "0" }
            : {},
        timeoutMs: (config.timeoutSeconds + 30) * 1000,
        onEvent: (event) => {
          if (event.phase === "training") {
            history.push(event);
            context.progress({ ...event, history: history.slice(-100) });
          } else context.progress(event);
          if (event.phase === "failed") failure = String(event.error);
        },
        onStart: (pid) => {
          let checking = false;
          monitor = setInterval(() => {
            if (checking) return;
            checking = true;
            void (async () => {
              try {
                await this.authorize(tenantId, by);
                if (program && (await checkWindow()) === "checkpoint")
                  writeFileSync(
                    join(run.storage_path, "pause.requested"),
                    "pause",
                  );
                if (config.method)
                  await this.assertUsable(
                    tenantId,
                    by,
                    data.id,
                    config.parentId,
                  );
                const owned = await this.ctx.db.get(
                  "SELECT id FROM jobs WHERE id=? AND run_owner=? AND status='running'",
                  [context.job.id, this.ctx.jobs.instanceId],
                );
                if (!owned)
                  throw new Error(
                    "The training lease moved to another runner.",
                  );
                const used = await processMemoryBytes(pid);
                if (
                  os.freemem() < 1536 * 1024 ** 2 ||
                  (used !== null && used > config.ramBudgetMb * 1024 ** 2)
                )
                  throw new Error(
                    "Training stopped at the memory reserve or job memory limit.",
                  );
              } catch (error) {
                failure = (error as Error).message;
                guard.abort();
              } finally {
                checking = false;
              }
            })();
          }, 1500);
          monitor.unref();
        },
      });
      clearInterval(monitor);
      signal.throwIfAborted();
      const metrics = JSON.parse(
        readFileSync(join(run.storage_path, "metrics.json"), "utf8"),
      );
      if (deployment) metrics.deploymentSha256 = deployment.sha256;
      await this.assertUsable(tenantId, by, data.id, config.parentId);
      if (
        config.method &&
        (!metrics.frozenUnchanged ||
          metrics.initialFingerprint === metrics.finalFingerprint ||
          !(metrics.deltaNorm > 0) ||
          metrics.datasetSha256 !== data.sha256 ||
          metrics.method !== config.method ||
          metrics.steps !== metrics.history.length ||
          metrics.tensorSha256 !==
            (await sha256OfFile(
              join(run.storage_path, "adapter_model.safetensors"),
            )) ||
          metrics.checkpointSha256 !==
            (await sha256OfFile(join(run.storage_path, "checkpoint.json"))))
      )
        throw AppError.invalid(
          "Invalid parameter, dataset or checkpoint evidence.",
        );
      const adapter = join(run.storage_path, "adapter.gguf"),
        info = readGguf(adapter);
      if (info.metadata["general.type"] !== "adapter" || !info.tensors.length)
        throw new Error(
          "The training worker did not produce a valid GGUF adapter.",
        );
      if (config.method)
        verifyLayout(info, statSync(adapter).size, manifest, config);
      const checksum = await sha256OfFile(adapter, context.signal);
      const completed = await this.ctx.db.run(
        "UPDATE training_runs SET status='trained',metrics=?,adapter_sha256=?,updated_at=? WHERE id=? AND status='running' AND job_id=? AND EXISTS (SELECT 1 FROM jobs WHERE id=? AND run_owner=? AND status='running')",
        [
          toJson(metrics),
          checksum,
          nowIso(),
          run.id,
          context.job.id,
          context.job.id,
          this.ctx.jobs.instanceId,
        ],
      );
      if (!completed.changes)
        throw new Error(
          "Training finished after its lease or approval state changed; results were not published.",
        );
      await this.ctx.audit.record({
        tenantId,
        actor: { type: "system" },
        action: "training.completed",
        target: { type: "training", id: run.id },
        details: {
          steps: metrics.steps,
          sha256: checksum,
          validationDelta: metrics.validationDelta,
        },
      });
      return { runId: run.id, metrics };
    } catch (error) {
      if (
        !context.signal.aborted &&
        failure === "Paused at a complete checkpoint"
      ) {
        await this.ctx.db.run(
          "UPDATE training_runs SET status='cancelled',error=?,updated_at=? WHERE id=? AND status='running' AND job_id=?",
          [failure, nowIso(), run.id, context.job.id],
        );
        return { paused: true };
      }
      if (!context.signal.aborted)
        await this.ctx.db.run(
          "UPDATE training_runs SET status='failed',error=?,updated_at=? WHERE id=? AND status='running' AND job_id=? AND EXISTS (SELECT 1 FROM jobs WHERE id=? AND run_owner=? AND status='running')",
          [
            failure ?? (error as Error).message,
            nowIso(),
            run.id,
            context.job.id,
            context.job.id,
            this.ctx.jobs.instanceId,
          ],
        );
      throw error;
    } finally {
      clearInterval(monitor);
      releaseBudget();
    }
  }
}
