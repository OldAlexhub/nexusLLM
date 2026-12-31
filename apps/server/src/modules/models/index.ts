import {
  copyFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import type { AppConfig } from "../../config";
import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import {
  downloadVerified,
  modelFacts,
  readGguf,
  sha256OfFile,
  type Engine,
  type ModelFacts,
  type WorkerModel,
} from "../engine";
import { isInside } from "../nexus-adapter";
import { AppError, newId, nowIso, type Logger } from "../shared";
import type { Settings } from "../tenancy";
import { CATALOG, catalogEntry, type CatalogEntry } from "./catalog";

export * from "./catalog";

export interface InstalledModel {
  id: string;
  name: string;
  kind: "chat" | "embedding";
  filePath: string;
  fileSize: number;
  sha256: string | null;
  catalogId: string | null;
  source: Record<string, unknown>;
  license: string | null;
  licenseVerified: boolean;
  facts: ModelFacts | null;
  capabilities: string[];
  enabled: boolean;
  createdAt: string;
  /** True when the file lives outside the models folder (imported in place; never deleted by Nexus LLM). */
  external: boolean;
}

interface Row {
  id: string;
  name: string;
  kind: "chat" | "embedding";
  file_path: string;
  file_size: number;
  sha256: string | null;
  catalog_id: string | null;
  source: string;
  license: string | null;
  license_verified: number;
  metadata: string;
  capabilities: string;
  status: string;
  enabled: number;
  created_at: string;
}

export class ModelRegistry {
  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly settings: Settings,
    private readonly engine: Engine,
    private readonly log: Logger,
  ) {}

  private toModel(r: Row): InstalledModel {
    const facts = fromJson<ModelFacts | null>(r.metadata, null);
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      filePath: r.file_path,
      fileSize: r.file_size,
      sha256: r.sha256,
      catalogId: r.catalog_id,
      source: fromJson(r.source, {}),
      license: r.license,
      licenseVerified: !!r.license_verified,
      facts: facts && Object.keys(facts).length ? facts : null,
      capabilities: fromJson(r.capabilities, []),
      enabled: !!r.enabled,
      createdAt: r.created_at,
      external: !isInside(this.config.modelsDir, r.file_path),
    };
  }

  async list(): Promise<InstalledModel[]> {
    return (
      await this.db.all<Row>("SELECT * FROM models ORDER BY kind, name")
    ).map((r) => this.toModel(r));
  }

  async get(id: string): Promise<InstalledModel | undefined> {
    const r = await this.db.get<Row>("SELECT * FROM models WHERE id = ?", [id]);
    return r ? this.toModel(r) : undefined;
  }

  async require(id: string): Promise<InstalledModel> {
    const m = await this.get(id);
    if (!m) throw AppError.notFound("Model");
    return m;
  }

  /** Default model per kind: owner's choice, else the first enabled one (largest chat model that fits). */
  async defaultModel(
    kind: "chat" | "embedding",
  ): Promise<InstalledModel | null> {
    const chosen = await this.settings.get<string | null>(
      `models.default.${kind}`,
      null,
    );
    const m = chosen ? await this.get(chosen) : undefined;
    if (m && m.enabled && existsSync(m.filePath)) return m;
    const candidates = (await this.list()).filter(
      (x) => x.kind === kind && x.enabled && existsSync(x.filePath),
    );
    if (!candidates.length) return null;
    candidates.sort((a, b) =>
      kind === "chat" ? b.fileSize - a.fileSize : a.fileSize - b.fileSize,
    );
    for (const candidate of candidates)
      if ((await this.engine.pool.preview(this.workerModel(candidate))).fits)
        return candidate;
    return null;
  }

  async setDefault(kind: "chat" | "embedding", id: string): Promise<void> {
    const m = await this.require(id);
    if (m.kind !== kind)
      throw AppError.invalid(
        `That is not a${kind === "embedding" ? "n embedding" : " chat"} model.`,
      );
    await this.settings.set(`models.default.${kind}`, id);
  }

  workerModel(m: InstalledModel): WorkerModel {
    return {
      id: m.id,
      name: m.name,
      filePath: m.filePath,
      fileSize: m.fileSize,
      sha256: m.sha256,
      kind: m.kind,
      facts: m.facts,
    };
  }

  /** Catalog with install state and fit assessment for this server. */
  async catalog() {
    const installed = new Map(
      (await this.list())
        .filter((m) => m.catalogId)
        .map((m) => [m.catalogId!, m]),
    );
    return await Promise.all(
      CATALOG.map(async (c) => {
        const size = c.files.reduce((a, f) => a + f.size, 0);
        const probe: WorkerModel = {
          id: c.id,
          name: c.name,
          filePath: "",
          fileSize: size,
          kind: c.kind,
          facts: null,
        };
        const preview = await this.engine.pool.preview(probe);
        return {
          ...c,
          downloadBytes: size,
          installedModelId: installed.get(c.id)?.id ?? null,
          estimatedRamBytes: preview.plan?.estimateBytes ?? null,
          fitsBudget: preview.fits,
          fitReason: preview.reason,
        };
      }),
    );
  }

  /** Called by the download job once files are verified. */
  async registerFile(input: {
    filePath: string;
    name: string;
    sha256: string | null;
    catalog?: CatalogEntry;
    source: Record<string, unknown>;
  }): Promise<InstalledModel> {
    const info = readGguf(input.filePath);
    const facts = modelFacts(info);

    const size = input.catalog
      ? input.catalog.files.reduce((a, f) => a + f.size, 0)
      : statSync(input.filePath).size;
    const kind =
      input.catalog?.kind ??
      (facts.kind === "embedding" ? "embedding" : "chat");
    const existing = await this.db.get<{ id: string }>(
      "SELECT id FROM models WHERE file_path = ?",
      [input.filePath],
    );
    const id = existing?.id ?? newId("mdl");
    const capabilities =
      input.catalog?.capabilities ??
      (kind === "embedding" ? ["embedding"] : ["chat"]);
    const license = input.catalog?.license.id ?? facts.license;
    await this.db.run(
      `INSERT INTO models (id, name, kind, file_path, file_size, sha256, catalog_id, source, license, license_verified, metadata, capabilities, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, file_size=excluded.file_size,
       sha256=excluded.sha256, metadata=excluded.metadata, catalog_id=excluded.catalog_id,
       source=excluded.source, license=excluded.license, license_verified=excluded.license_verified,
       capabilities=excluded.capabilities`,
      [
        id,
        input.name,
        kind,
        input.filePath,
        size,
        input.sha256,
        input.catalog?.id ?? null,
        toJson(input.source),
        license,
        input.catalog ? 1 : 0,
        toJson(facts),
        toJson(capabilities),
        nowIso(),
      ],
    );
    this.log.info("model registered", {
      model: input.name,
      kind,
      params: facts.parameters,
      quant: facts.quantization,
    });
    return await this.require(id);
  }

  /** Download job body for a catalog entry (resumable; verified). */
  async installFromCatalog(
    catalogId: string,
    ctx: {
      signal: AbortSignal;
      progress: (p: Record<string, unknown>) => void;
    },
  ): Promise<InstalledModel> {
    const c = catalogEntry(catalogId);
    if (!c) throw AppError.notFound("Catalog model");
    const dir = join(this.config.modelsDir, c.id);
    const total = c.files.reduce((a, f) => a + f.size, 0);
    let done = 0;
    for (const f of c.files) {
      await downloadVerified({
        url: f.url,
        dest: join(dir, f.name),
        sha256: f.sha256,
        size: f.size,
        signal: ctx.signal,
        onProgress: (p) =>
          ctx.progress({
            receivedBytes: done + p.receivedBytes,
            totalBytes: total,
            bytesPerSecond: Math.round(p.bytesPerSecond),
            file: f.name,
          }),
      });
      done += f.size;
    }
    ctx.progress({
      receivedBytes: total,
      totalBytes: total,
      phase: "registering",
    });
    return await this.registerFile({
      filePath: join(dir, c.files[0]!.name),
      name: c.name,
      sha256: c.files[0]!.sha256,
      catalog: c,
      source: {
        type: "catalog",
        repo: c.source.repo,
        revision: c.source.revision,
      },
    });
  }

  /** Imports a GGUF file already on the server, either copied into the models folder or used in place. */
  async importLocal(
    path: string,
    mode: "copy" | "reference",
    name?: string,
  ): Promise<InstalledModel> {
    const full = resolve(path.trim());
    if (extname(full).toLowerCase() !== ".gguf")
      throw AppError.invalid("Choose a .gguf model file.");
    if (!existsSync(full) || !statSync(full).isFile())
      throw AppError.invalid("That file doesn't exist on the server.");
    if (isInside(this.config.dataDir, full))
      throw AppError.invalid(
        "Model files must not live in the backed-up data folder. Move it to the models folder first.",
      );
    let info;
    try {
      info = readGguf(full);
    } catch (e) {
      throw AppError.invalid(
        `That file isn't a usable GGUF model: ${(e as Error).message}`,
      );
    }
    const facts = modelFacts(info);
    const fileSize = statSync(full).size;
    for (const tensor of info.tensors) {
      if (
        tensor.bytes === null ||
        info.dataOffset + tensor.offset + tensor.bytes > fileSize
      )
        throw AppError.invalid(
          "The GGUF file is incomplete or uses an unsupported tensor type. Nothing was registered.",
        );
    }
    const checksum = await sha256OfFile(full);
    const known = CATALOG.find(
      (c) =>
        c.files.length === 1 &&
        c.files[0]!.sha256 === checksum &&
        c.files[0]!.size === fileSize,
    );
    let target = full;
    if (mode === "copy") {
      target = join(this.config.modelsDir, "imported", basename(full));
      if (existsSync(target))
        throw AppError.conflict(
          "A model with that file name was already imported.",
        );
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(full, target);
    }
    return await this.registerFile({
      filePath: target,
      name:
        name?.trim() || known?.name || facts.name || basename(full, ".gguf"),
      sha256: checksum,
      catalog: known,
      source: {
        type: "import",
        original: full,
        mode,
        revision: known?.source.revision ?? null,
      },
    });
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    await this.require(id);
    await this.db.run("UPDATE models SET enabled = ? WHERE id = ?", [
      enabled ? 1 : 0,
      id,
    ]);
    if (!enabled) void this.engine.pool.unload(id);
  }

  /** Unloads and removes a model. Files are deleted only if they live in the models folder. */
  async remove(id: string): Promise<{ deletedFiles: boolean }> {
    if (await this.db.get("SELECT 1 FROM evolution_runs r, jsonb_array_elements(r.plan->'arms') a WHERE a->'ref'->>'modelId'=? AND r.state IN ('active','historical','canary','checking','queued','running','shadow','approved') LIMIT 1",[id]))
      throw AppError.conflict("This model is reserved for evaluation or recovery. Review its generations before removing it.");
    const m = await this.require(id);
    if (
      await this.db.get(
        "SELECT id FROM jobs WHERE type='coding.propose' AND payload::jsonb->>'modelId'=? AND status IN ('queued','running') LIMIT 1",
        [id],
      )
    )
      throw AppError.conflict(
        "This model is reserved by a queued or running coding task.",
      );
    if (
      await this.db.get(
        "SELECT t.job_id FROM specialist_tasks t JOIN jobs j ON j.id=t.job_id WHERE t.config::jsonb ->> 'modelId'=? AND j.status IN ('queued','running') LIMIT 1",
        [id],
      )
    )
      throw AppError.conflict(
        "This model is reserved by a queued or running specialist task.",
      );
    if (
      await this.db.get(
        "SELECT id FROM training_runs WHERE base_model_id=? LIMIT 1",
        [id],
      )
    )
      throw AppError.conflict(
        "Training records reference this base model. Keep it to preserve adapter compatibility and reproducibility.",
      );
    const used = await this.db.get<{ name: string }>(
      `SELECT a.name FROM agents a LEFT JOIN agent_versions v
       ON v.agent_id=a.id AND v.version=a.published_version
       WHERE a.status != 'archived' AND (a.draft::jsonb ->> 'modelId' = ? OR v.config::jsonb ->> 'modelId' = ?) LIMIT 1`,
      [id, id],
    );
    if (used)
      throw AppError.conflict(
        `This model is used by ${used.name}. Change that specialist's draft and published model first.`,
      );
    if (
      await this.db.get(
        "SELECT id FROM knowledge_bases WHERE embedding_model_id=? LIMIT 1",
        [id],
      )
    )
      throw AppError.conflict(
        "This model is used by a knowledge base. Change its embedding model before removal.",
      );
    if (
      this.engine.pool
        .status()
        .some(
          (w) =>
            w.modelId === id &&
            (w.inflight || w.queued || w.state === "starting"),
        )
    )
      throw AppError.conflict(
        "This model has active requests. Wait for them to finish before removal.",
      );
    await this.engine.pool.unload(id);
    let deletedFiles = false;
    // A catalogue match describes the bytes, not ownership of a whole directory.
    // Delete only the registered file and verify the physical path before touching it.
    if (!m.external && existsSync(m.filePath)) {
      const root = realpathSync(this.config.modelsDir);
      const target = realpathSync(m.filePath);
      if (!isInside(root, target) || target === root)
        throw AppError.conflict(
          "The model path resolves outside its storage directory; no file was removed.",
        );
      rmSync(target);
      deletedFiles = true;
    }
    await this.db.run("DELETE FROM models WHERE id = ?", [id]);
    for (const kind of ["chat", "embedding"])
      if ((await this.settings.get(`models.default.${kind}`, null)) === id)
        await this.settings.set(`models.default.${kind}`, null);
    return { deletedFiles };
  }

  async diskUsageBytes(): Promise<number> {
    return (await this.list())
      .filter((m) => !m.external)
      .reduce((a, m) => a + m.fileSize, 0);
  }
}
