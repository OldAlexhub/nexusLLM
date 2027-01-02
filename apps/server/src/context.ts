import { Orchestrator, policy } from "./modules/orchestration";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AppConfig } from "./config";
import { Agents } from "./modules/agents";
import { Assignments } from "./modules/automation/assignments";
import { Academy } from "./modules/academy";
import { Learning } from "./modules/learning";
import { Automation } from "./modules/automation";
import { Continuous } from "./modules/training/continuous";
import { Training } from "./modules/training";
import { Evaluation } from "./modules/evaluation";
import { CpuTuning } from "./modules/diagnostics/tuning";
import { Attachments } from "./modules/attachments";
import { SpecialistTasks } from "./modules/api-tasks";
import { Coding } from "./modules/coding";
import { CodingRemotes } from "./modules/coding/remotes";
import { Integrations } from "./modules/integrations";
import { DatabaseTools } from "./modules/database-tools";
import { McpTools } from "./modules/mcp";
import { ChatService } from "./modules/chat";
import { Db, schemaMigrations } from "./modules/db";
import { Engine } from "./modules/engine";
import { Jobs } from "./modules/jobs";
import { Embedder, KnowledgeService } from "./modules/knowledge";
import { MemoryService } from "./modules/memory";
import { ModelRegistry } from "./modules/models";
import {
  ApiKeys,
  AuditLog,
  Identity,
  LoginGuard,
  RateLimiter,
  SecretBox,
} from "./modules/security";
import { AppError, type Logger } from "./modules/shared";
import { Settings, Tenants } from "./modules/tenancy";
import { VerificationClock } from "./modules/security/verification-clock";
import { Skills } from "./modules/skills";
import {
  StudioRuntimes,
  STUDIO_RUNTIME_KINDS,
  type StudioRuntimeKind,
} from "./modules/skills/studio-runtime";
import { ManagedSearch } from "./modules/skills/managed-search";
import { localMedia, mediaKind } from "./modules/skills/media";

export interface AppContext {
  config: AppConfig;
  log: Logger;
  db: Db;
  settings: Settings;
  box: SecretBox;
  audit: AuditLog;
  identity: Identity;
  tenants: Tenants;
  apiKeys: ApiKeys;
  engine: Engine;
  models: ModelRegistry;
  jobs: Jobs;
  embedder: Embedder;
  knowledge: KnowledgeService;
  memory: MemoryService;
  agents: Agents;
  automation: Automation;
  assignments: Assignments;
  learning: Learning;
  academy: Academy;
  continuous: Continuous;
  lifecycle: import("./modules/lifecycle").Lifecycle;
  evolution: import("./modules/evolution").Evolution;
  training: Training;
  evaluation: Evaluation;
  tuning: CpuTuning;
  attachments: Attachments;
  specialistTasks: SpecialistTasks;
  coding: Coding;
  codingRemotes: CodingRemotes;
  integrations: Integrations;
  databaseTools: DatabaseTools;
  mcp: McpTools;
  chat: ChatService;
  orchestrator: Orchestrator;
  skills: Skills;
  studioRuntimes: StudioRuntimes;
  managedSearch: ManagedSearch;
  rateLimiter: RateLimiter;
  loginGuard: LoginGuard;
  startedAt: number;
  close(): Promise<void>;
}

const KEYCHECK = "nexus-llm-keycheck";

/** Chooses the encryption key and detects a changed key instead of silently failing to decrypt later. */
async function openSecretBox(
  config: AppConfig,
  settings: Settings,
  log: Logger,
): Promise<SecretBox> {
  const keyFile = join(config.dataDir, "master.key");
  let box = SecretBox.fromConfig(config.masterKey, keyFile);
  const check = await settings.get<string | null>("crypto.keycheck", null);
  if (!check) {
    await settings.set("crypto.keycheck", box.seal(KEYCHECK));
    return box;
  }
  try {
    if (box.open(check) === KEYCHECK) return box;
  } catch {
    /* fall through */
  }
  if (config.masterKey && existsSync(keyFile)) {
    const fileBox = SecretBox.fromConfig(null, keyFile);
    try {
      if (fileBox.open(check) === KEYCHECK) {
        config.warnings.push(
          "Secrets are still protected by the local key file because they were created before APP_SECRET was set.",
        );
        return fileBox;
      }
    } catch {
      /* fall through */
    }
  }
  log.error(
    "encryption key changed: stored two-step verification secrets cannot be read",
  );
  throw new Error(
    "APP_SECRET does not match this database. Restore the original Nexus-managed secret before starting; encrypted data has not been changed.",
  );
}

export async function createContext(
  config: AppConfig,
  log: Logger,
): Promise<AppContext> {
  const db = new Db(config.databaseUrl, config.databaseSchema);
  await db.connect();
  const applied = await db.migrate(schemaMigrations);
  if (applied.length) log.info("database migrated", { applied });
  const settings = new Settings(db);
  const box = await openSecretBox(config, settings, log);
  const audit = new AuditLog(db);
  const identity = new Identity(
    db,
    box,
    config.dataDir,
    new VerificationClock(config.verifyNetworkTime),
  );
  const tenants = new Tenants(db);
  const apiKeys = new ApiKeys(db);
  const engine = new Engine(config, settings, log);
  const models = new ModelRegistry(
    db,
    config,
    settings,
    engine,
    log.child({ module: "models" }),
  );
  const jobs = new Jobs(db, log.child({ module: "jobs" }));
  const embedder = new Embedder(models, engine);
  const knowledge = new KnowledgeService(
    db,
    config.dataDir,
    embedder,
    jobs,
    log.child({ module: "knowledge" }),
    settings,
  );
  const memory = new MemoryService(
    db,
    embedder,
    log.child({ module: "memory" }),
  );
  const agents = new Agents(db);
  const training = new Training({
    config,
    db,
    jobs,
    engine,
    models,
    audit,
    log,
  });
  const attachments = new Attachments(db);
  const chat = new ChatService(
    db,
    engine,
    models,
    knowledge,
    memory,
    log.child({ module: "chat" }),
    training,
    attachments,
  );

  // Durable, resumable installs: partial downloads resume from where they stopped.
  jobs.register(
    "models.install",
    async (ctx) => {
      const m = await models.installFromCatalog(
        String(ctx.job.payload.catalogId),
        ctx,
      );
      return { modelId: m.id, name: m.name };
    },
    { concurrency: 1, resumable: true },
  );
  jobs.register(
    "engine.install",
    async (ctx) => {
      await engine.runtime.install(String(ctx.job.payload.variant), {
        signal: ctx.signal,
        onProgress: (p) =>
          ctx.progress({
            receivedBytes: p.receivedBytes,
            totalBytes: p.totalBytes,
            bytesPerSecond: Math.round(p.bytesPerSecond),
            file: p.file,
          }),
      });
      return { variant: ctx.job.payload.variant };
    },
    { concurrency: 1, resumable: true },
  );

  const rateLimiter = new RateLimiter();
  const integrations = new Integrations({ db, box, audit, rateLimiter });
  const databaseTools = new DatabaseTools({
    db,
    box,
    audit,
    rateLimiter,
    config,
  });
  const mcp = new McpTools({ db, box, audit, rateLimiter, integrations });
  const automation = new Automation({
    db,
    jobs,
    chat,
    knowledge,
    memory,
    agents,
    audit,
    log,
    integrations,
    databaseTools,
    mcp,
  });

  const evaluation = new Evaluation({
    config,
    engine,
    db,
    jobs,
    chat,
    agents,
    training,
    automation,
    models,
    audit,
  });
  const tuning = new CpuTuning({
    config,
    db,
    settings,
    models,
    engine,
    automation,
    audit,
    log,
  });
  const specialistTasks = new SpecialistTasks({
    db,
    jobs,
    agents,
    apiKeys,
    chat,
    audit,
    log,
  });
  const coding = new Coding({
    db,
    jobs,
    chat,
    automation,
    tenants,
    audit,
    engine,
  });
  const codingRemotes = new CodingRemotes({
    db,
    coding,
    box,
    audit,
    rateLimiter,
    automation,
  });
  const sweep = setInterval(() => rateLimiter.sweep(), 5 * 60_000);
  sweep.unref();
  const maintenance = setInterval(
    () =>
      void db.get("SELECT 1 WHERE lifecycle_open('maintenance')").then(open=>open && memory.center.tick(
          () =>
            assignments.resources.holds.size > 0 ||
            engine.pool.status().some((w) => w.inflight > 0),
        )
        ).catch(() => log.warn("Memory maintenance deferred")),
    300000,
  );
  maintenance.unref();
  const studioRuntimes = new StudioRuntimes(
    config.runtimeDir,
    config.modelsDir,
  );
  const managedSearch = new ManagedSearch(studioRuntimes);
  knowledge.connectOcr(async (filename, content, signal) => {
    if (!/\.pdf$/i.test(filename)) mediaKind(filename, content);
    const result = await localMedia(
      { studioRuntimes, engine },
      "ocr",
      { filename, content },
      signal,
    );
    if (!result.text.trim()) throw new Error("OCR found no readable text.");
    return result.text;
  });
  jobs.register(
    "studio.runtime.install",
    async (task) => {
      const kind = task.job.payload.kind as StudioRuntimeKind;
      if (!STUDIO_RUNTIME_KINDS.includes(kind))
        throw new Error("Unknown Studio runtime.");
      const release = await engine.reserveExternal(768 * 1024 ** 2);
      try {
        await studioRuntimes.install(kind, task);
        return studioRuntimes.describe(kind);
      } finally {
        release();
      }
    },
    { concurrency: 1, resumable: true },
  );
  const skills = new Skills({
    db,
    settings,
    audit,
    rateLimiter,
    knowledge,
    memory,
    attachments,
    integrations,
    mcp,
    databaseTools,
    coding,
    automation,
    agents,
    chat,
    models,
    engine,
    studioRuntimes,
    managedSearch,
  });
  chat.connectSkills(skills);
  const orchestrator = new Orchestrator({
    db,
    engine,
    models,
    training,
    skills,
    embedder,
    attachments,
    databaseTools,
    integrations,
    mcp,
  });
  chat.orchestrator = orchestrator;
  coding.connectResearch(async (tenantId, userId, query, signal) => {
    const { settings } = await policy(orchestrator.ctx, tenantId, userId);
    if (
      settings.mode === "manual" ||
      settings.blocked.includes("research") ||
      !(await skills.preferences(tenantId, userId)).researchEnabled ||
      !(await skills.provider()).enabled
    )
      throw AppError.unavailable(
        "Automatic research is off. Check Routing and Web research in Skills & Integrations, or select Web off to work locally.",
      );
    const result = await skills.execute(
      "research",
      { operation: "search", query, readPages: true },
      { tenantId, userId, signal, allowResearch: true, tokenBudget: 0 },
    );
    return (result.citations ?? [])
      .filter((c) => /^https:\/\//i.test(c.url ?? ""))
      .slice(0, 4)
      .map((c) => ({
        title: c.title.slice(0, 140),
        url: c.url!,
        excerpt: c.excerpt.slice(0, 280),
      }));
  });
  const assignments = new Assignments({
    db,
    jobs,
    automation,
    models,
    engine,
    orchestrator,
    memory,
    chat,
    coding,
    attachments,
    skills,
    databaseTools,
    agents,
    knowledge,
    studioRuntimes,
    log,
  });
  automation.assignments = assignments;
  const learning = new Learning({
    db,
    memory,
    assignments,
    automation,
    embedder,
    log,
  });
  automation.learning = learning;
  const academy = new Academy(assignments, learning);
  automation.academy = academy;
  const continuous = new Continuous(academy, training);
  automation.continuous = continuous;
  const { Evolution } = await import("./modules/evolution");
  const evolution = new Evolution({...orchestrator.ctx,config,jobs,chat,agents,automation,audit,assignments,continuous,learning});
  automation.evolution = evolution;
  orchestrator.evolution = evolution;
  const {Lifecycle}=await import("./modules/lifecycle");
  const lifecycle=new Lifecycle({db,config,jobs,engine,models,assignments,learning,automation,academy,training,continuous,evolution,memory,knowledge,log});
  automation.lifecycle=lifecycle;
  automation.start();
  // Enqueue only after every job handler and the optional OCR extractor are connected.
  await knowledge.repairLegacyIndex();

  return {
    config,
    log,
    db,
    settings,
    box,
    audit,
    identity,
    tenants,
    apiKeys,
    engine,
    models,
    jobs,
    embedder,
    knowledge,
    memory,
    agents,
    automation,
    training,
    evaluation,
    tuning,
    attachments,
    specialistTasks,
    coding,
    codingRemotes,
    mcp,
    integrations,
    databaseTools,
    chat,
    assignments,
    learning,
    academy,
    continuous,
    evolution,
    lifecycle,
    orchestrator,
    skills,
    studioRuntimes,
    managedSearch,
    rateLimiter,
    loginGuard: new LoginGuard(),
    startedAt: Date.now(),
    async close() {
      clearInterval(sweep);
      clearInterval(maintenance);
      managedSearch.close();
      databaseTools.close();
      await automation.stop();
      await tuning.close();
      await jobs.stop();
      await engine.pool.stopAll();
      await db.close();
    },
  };
}
