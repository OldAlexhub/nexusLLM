import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import type { AppConfig } from "../../config";
import type { Db } from "../db";
import { fromJson, toJson } from "../db";
import { downloadVerified, modelFacts, readGguf, type Engine, type ModelFacts, type WorkerModel } from "../engine";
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

  list(): InstalledModel[] {
    return this.db.all<Row>("SELECT * FROM models ORDER BY kind, name").map((r) => this.toModel(r));
  }

  get(id: string): InstalledModel | undefined {
    const r = this.db.get<Row>("SELECT * FROM models WHERE id = ?", [id]);
    return r ? this.toModel(r) : undefined;
  }

  require(id: string): InstalledModel {
    const m = this.get(id);
    if (!m) throw AppError.notFound("Model");
    return m;
  }

  /** Default model per kind: owner's choice, else the first enabled one (largest chat model that fits). */
  defaultModel(kind: "chat" | "embedding"): InstalledModel | null {
    const chosen = this.settings.get<string | null>(`models.default.${kind}`, null);
    const m = chosen ? this.get(chosen) : undefined;
    if (m && m.enabled && existsSync(m.filePath)) return m;
    const candidates = this.list().filter((x) => x.kind === kind && x.enabled && existsSync(x.filePath));
    if (!candidates.length) return null;
    return candidates.sort((a, b) => (kind === "chat" ? b.fileSize - a.fileSize : a.fileSize - b.fileSize)).find((c) => this.engine.pool.preview(this.workerModel(c)).fits) ?? candidates[0]!;
  }

  setDefault(kind: "chat" | "embedding", id: string): void {
    const m = this.require(id);
    if (m.kind !== kind) throw AppError.invalid(`That is not a${kind === "embedding" ? "n embedding" : " chat"} model.`);
    this.settings.set(`models.default.${kind}`, id);
  }

  workerModel(m: InstalledModel): WorkerModel {
    return { id: m.id, name: m.name, filePath: m.filePath, fileSize: m.fileSize, kind: m.kind, facts: m.facts };
  }

  /** Catalog with install state and fit assessment for this server. */
  catalog() {
    const installed = new Map(this.list().filter((m) => m.catalogId).map((m) => [m.catalogId!, m]));
    return CATALOG.map((c) => {
      const size = c.files.reduce((a, f) => a + f.size, 0);
      const probe: WorkerModel = { id: c.id, name: c.name, filePath: "", fileSize: size, kind: c.kind, facts: null };
      const preview = this.engine.pool.preview(probe);
      return {
        ...c,
        downloadBytes: size,
        installedModelId: installed.get(c.id)?.id ?? null,
        estimatedRamBytes: preview.plan?.estimateBytes ?? null,
        fitsBudget: preview.fits,
        fitReason: preview.reason,
      };
    });
  }

  /** Called by the download job once files are verified. */
  registerFile(input: { filePath: string; name: string; sha256: string | null; catalog?: CatalogEntry; source: Record<string, unknown> }): InstalledModel {
    const info = readGguf(input.filePath);
    const facts = modelFacts(info);
    const size = input.catalog ? input.catalog.files.reduce((a, f) => a + f.size, 0) : statSync(input.filePath).size;
    const kind = input.catalog?.kind ?? (facts.kind === "embedding" ? "embedding" : "chat");
    const existing = this.db.get<{ id: string }>("SELECT id FROM models WHERE file_path = ?", [input.filePath]);
    const id = existing?.id ?? newId("mdl");
    const capabilities = input.catalog?.capabilities ?? (kind === "embedding" ? ["embedding"] : ["chat"]);
    const license = input.catalog?.license.id ?? facts.license;
    this.db.run(
      `INSERT INTO models (id, name, kind, file_path, file_size, sha256, catalog_id, source, license, license_verified, metadata, capabilities, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name, file_size=excluded.file_size, sha256=excluded.sha256, metadata=excluded.metadata`,
      [id, input.name, kind, input.filePath, size, input.sha256, input.catalog?.id ?? null, toJson(input.source), license, input.catalog ? 1 : 0, toJson(facts), toJson(capabilities), nowIso()],
    );
    this.log.info("model registered", { model: input.name, kind, params: facts.parameters, quant: facts.quantization });
    return this.require(id);
  }

  /** Download job body for a catalog entry (resumable; verified). */
  async installFromCatalog(catalogId: string, ctx: { signal: AbortSignal; progress: (p: Record<string, unknown>) => void }): Promise<InstalledModel> {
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
        onProgress: (p) => ctx.progress({ receivedBytes: done + p.receivedBytes, totalBytes: total, bytesPerSecond: Math.round(p.bytesPerSecond), file: f.name }),
      });
      done += f.size;
    }
    ctx.progress({ receivedBytes: total, totalBytes: total, phase: "registering" });
    return this.registerFile({ filePath: join(dir, c.files[0]!.name), name: c.name, sha256: c.files[0]!.sha256, catalog: c, source: { type: "catalog", repo: c.source.repo, revision: c.source.revision } });
  }

  /** Imports a GGUF file already on the server, either copied into the models folder or used in place. */
  importLocal(path: string, mode: "copy" | "reference", name?: string): InstalledModel {
    const full = resolve(path.trim());
    if (extname(full).toLowerCase() !== ".gguf") throw AppError.invalid("Choose a .gguf model file.");
    if (!existsSync(full) || !statSync(full).isFile()) throw AppError.invalid("That file doesn't exist on the server.");
    if (isInside(this.config.dataDir, full)) throw AppError.invalid("Model files must not live in the backed-up data folder. Move it to the models folder first.");
    let info;
    try {
      info = readGguf(full);
    } catch (e) {
      throw AppError.invalid(`That file isn't a usable GGUF model: ${(e as Error).message}`);
    }
    const facts = modelFacts(info);
    let target = full;
    if (mode === "copy") {
      target = join(this.config.modelsDir, "imported", basename(full));
      if (existsSync(target)) throw AppError.conflict("A model with that file name was already imported.");
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(full, target);
    }
    return this.registerFile({ filePath: target, name: name?.trim() || facts.name || basename(full, ".gguf"), sha256: null, source: { type: "import", original: full, mode } });
  }

  setEnabled(id: string, enabled: boolean): void {
    this.require(id);
    this.db.run("UPDATE models SET enabled = ? WHERE id = ?", [enabled ? 1 : 0, id]);
    if (!enabled) void this.engine.pool.unload(id);
  }

  /** Unloads and removes a model. Files are deleted only if they live in the models folder. */
  async remove(id: string): Promise<{ deletedFiles: boolean }> {
    const m = this.require(id);
    await this.engine.pool.unload(id);
    let deletedFiles = false;
    if (!m.external) {
      const c = m.catalogId ? catalogEntry(m.catalogId) : undefined;
      if (c) rmSync(join(this.config.modelsDir, c.id), { recursive: true, force: true });
      else rmSync(m.filePath, { force: true });
      deletedFiles = true;
    }
    this.db.run("DELETE FROM models WHERE id = ?", [id]);
    for (const kind of ["chat", "embedding"]) if (this.settings.get(`models.default.${kind}`, null) === id) this.settings.set(`models.default.${kind}`, null);
    return { deletedFiles };
  }

  diskUsageBytes(): number {
    return this.list().filter((m) => !m.external).reduce((a, m) => a + m.fileSize, 0);
  }
}
