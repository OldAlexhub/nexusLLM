// Development-only release lifecycle test. Runs against a disposable PostgreSQL cluster.
// npm run nexus:simulate -- --commit HEAD --nexus "G:/Smart Windows Server Platform"
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";
import pg from "pg";
import { loadNexusContract } from "./contract.mjs";
import { zipSync, strToU8 } from "fflate";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const argv = process.argv.slice(2);
const opt = (key, fallback) =>
  argv.includes("--" + key) ? argv[argv.indexOf("--" + key) + 1] : fallback;
const commit = execFileSync(
  "git",
  ["rev-parse", "--verify", `${opt("commit", "HEAD")}^{commit}`],
  { cwd: root, encoding: "utf8" },
).trim();
const nexus = opt(
  "nexus",
  process.env.NEXUS_SOURCE_DIR || "G:/Smart Windows Server Platform",
);
if (!process.env.NXLLM_TEST_DATABASE_URL || process.env.NODE_ENV !== "test")
  throw new Error(
    "Use npm run nexus:simulate so the test database is disposable.",
  );
const work = mkdtempSync(join(tmpdir(), "nxllm-nexus-pg-"));
const results = [],
  children = new Set();
const admin = new pg.Client({
  connectionString: process.env.NXLLM_TEST_DATABASE_URL,
});
const password = randomBytes(24).toString("hex"),
  secret = randomBytes(48).toString("hex");
const dbUrl = new URL(process.env.NXLLM_TEST_DATABASE_URL);
dbUrl.username = "nxllm_release";
dbUrl.password = password;
dbUrl.pathname = "/nxllm_release";
const storage = join(work, "Storage", "nexus-llm", "local"),
  models = join(work, "models"),
  runtime = join(work, "runtime");
const studio2 = !!opt("studio-runtimes", null);
let scienceJunction;
const npmCli = join(
  dirname(process.execPath),
  "node_modules/npm/bin/npm-cli.js",
);
function assert(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}${detail ? " (" + detail + ")" : ""}`,
  );
  if (!ok) throw new Error(name);
}
function safe(path) {
  const full = resolve(path);
  if (!full.startsWith(resolve(work) + sep))
    throw new Error("Unsafe simulation path");
  return full;
}
async function command(args, cwd, env, timeout = 600000) {
  return new Promise((done, reject) => {
    const p = spawn(process.execPath, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let tail = "";
    for (const stream of [p.stdout, p.stderr])
      stream.on("data", (d) => {
        tail = (tail + d).slice(-2500);
      });
    const timer = setTimeout(() => p.kill(), timeout);
    p.once("error", reject);
    p.once("exit", (code) => {
      clearTimeout(timer);
      done({ code, tail });
    });
  });
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((done, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => done(port));
    });
  });
async function stop(p) {
  if (p.exitCode !== null) {
    children.delete(p);
    return;
  }
  if (process.platform === "win32")
    spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
  else p.kill("SIGKILL");
  await Promise.race([new Promise((r) => p.once("exit", r)), pause(5000)]);
  children.delete(p);
}
let buildIsolatedEnv,
  planDatabaseWiring,
  resolveCommand,
  analysis,
  contractEvidence;
function environment(port, database = dbUrl.href) {
  const url = new URL(database);
  const connection = {
    host: url.hostname,
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    url: database,
  };
  const wiring = planDatabaseWiring(
    analysis.database,
    analysis.env,
    connection,
    "nexusllm",
  );
  if (wiring.status !== "auto" || !wiring.env.DATABASE_URL)
    throw new Error(
      "Nexus did not automatically wire DATABASE_URL from the detected application settings.",
    );
  return buildIsolatedEnv({
    homeDir: join(work, "home"),
    pathDirs: [dirname(process.execPath)],
    port,
    appEnv: {
      NEXUS_APP_ID: "nexus-llm",
      NEXUS_STORAGE_DIR: storage,
      APP_SECRET: secret,
      ...wiring.env,
      NXLLM_MODELS_PATH: models,
      NXLLM_RUNTIME_PATH: runtime,
      NXLLM_RAM_BUDGET_MB: studio2 ? "4096" : "1024",
      NXLLM_MAX_THREADS: "2",
      NXLLM_LOG_LEVEL: "error",
      npm_config_cache: join(work, "npm-cache"),
    },
  });
}
async function request(instance, path, options = {}) {
  return fetch(instance.base + path, {
    ...options,
    signal: AbortSignal.timeout(10000),
  });
}
async function start(release, database) {
  const port = await freePort();
  const p = spawn(process.execPath, ["apps/server/dist/main.js"], {
    cwd: release,
    env: environment(port, database),
    windowsHide: true,
    stdio: "ignore",
  });
  children.add(p);
  const instance = { p, base: `http://127.0.0.1:${port}` };
  for (let i = 0; i < 160; i++) {
    if (p.exitCode !== null) break;
    try {
      if ((await request(instance, "/health")).status === 200) return instance;
    } catch {}
    await pause(250);
  }
  throw new Error("Release did not become ready.");
}
const query = async (sql, values) => (await admin.query(sql, values)).rows;
const owner = async () =>
  (await appDb.query("SELECT owner FROM leases WHERE name='jobs'")).rows[0]
    ?.owner;
let appDb;
try {
  if (studio2) {
    const source = resolve(opt("studio-runtimes", null), "studio-2", "science");
    if (!existsSync(source))
      throw new Error(
        "Install the pinned science runtime before this rehearsal.",
      );
    mkdirSync(join(runtime, "studio-2"), { recursive: true });
    const link = safe(join(runtime, "studio-2", "science"));
    // Reuse only science assets; training and all other runtime state stay disposable.
    symlinkSync(source, link, "junction");
    scienceJunction = link;
  }
  await admin.connect();
  await query(
    `CREATE ROLE nxllm_release LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${password}'`,
  );
  await query("CREATE DATABASE nxllm_release OWNER nxllm_release");
  await query("REVOKE ALL ON DATABASE nxllm_release FROM PUBLIC");
  appDb = new pg.Client({ connectionString: dbUrl.href });
  await appDb.connect();
  assert(
    "dedicated database uses restricted application login",
    !(
      await appDb.query(
        "SELECT rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user",
      )
    ).rows.some((r) => r.rolsuper || r.rolcreatedb || r.rolcreaterole),
  );
  const contract = await loadNexusContract({
    nexusRoot: nexus,
    sourceMap: opt("nexus-map"),
    outputDir: work,
  });
  ({
    buildIsolatedEnv,
    planDatabaseWiring,
    resolveCommand,
    evidence: contractEvidence,
  } = contract);
  const archive = join(work, "source.tar"),
    source = join(work, "source");
  mkdirSync(source);
  execFileSync("git", ["archive", "--format=tar", "-o", archive, commit], {
    cwd: root,
  });
  execFileSync("tar", ["-xf", archive, "-C", source], { windowsHide: true });
  analysis = JSON.parse(JSON.stringify(contract.analyzeProject(source)));
  assert(
    "Nexus detects automatic npm migrations in the clean source",
    analysis.migrations?.autoRunnable &&
      analysis.migrations.command?.command === "npm" &&
      analysis.migrations.command.args.join(" ") === "run migrate",
  );
  const dep = readFileSync(
    join(nexus, "packages/deployment/src/deployments.ts"),
    "utf8",
  );
  const excluded = new Set(
    [
      ...dep
        .match(/const EXCLUDE_DIRS = new Set\(\[([\s\S]*?)\]\)/)[1]
        .matchAll(/"([^"]+)"/g),
    ].map((m) => m[1]),
  );
  const release = join(work, "releases", "1");
  mkdirSync(dirname(release));
  cpSync(source, release, {
    recursive: true,
    filter: (path) =>
      !relative(source, path)
        .split(sep)
        .some((s) => excluded.has(s)) &&
      !/^\.env(\.(local|development|production|test))?(\.local)?$/i.test(
        basename(path),
      ),
  });
  assert(
    "clean Git release excludes models, credentials and development data",
    !existsSync(join(release, ".nxllm-dev")) &&
      !existsSync(join(release, ".env")),
  );
  const env = environment(0);
  delete env.PORT;
  delete env.HOST;
  let r = await command(
    [npmCli, "ci", "--no-audit", "--no-fund", "--include=dev"],
    release,
    env,
  );
  assert(
    "clean dependency installation",
    r.code === 0,
    r.code === 0 ? "" : r.tail,
  );
  const index = safe(join(release, "apps/studio/index.html")),
    hidden = safe(index + ".test-hidden");
  renameSync(index, hidden);
  try {
    r = await command(["scripts/build.mjs"], release, env);
    assert(
      "build rejects missing Studio source",
      r.code !== 0 && r.tail.includes("Required release source is missing"),
    );
  } finally {
    renameSync(hidden, index);
  }
  const invalid = safe(
    join(release, "apps/server/src/modules/db/migrations/pg_999_invalid.sql"),
  );
  writeFileSync(invalid, "CREATE TABLE broken (");
  try {
    r = await command(["scripts/build.mjs"], release, env);
    assert(
      "build rejects invalid PostgreSQL migrations",
      r.code !== 0 && r.tail.includes("Invalid PostgreSQL migration"),
    );
  } finally {
    rmSync(invalid);
  }
  r = await command(["scripts/build.mjs"], release, env);
  assert("complete production build", r.code === 0, r.code === 0 ? "" : r.tail);
  const migration = resolveCommand(
    analysis.migrations.command.command,
    analysis.migrations.command.args,
    { nodeExe: process.execPath },
  );
  const migrationEnv = environment(0);
  const migrationProcessEnv = {
    ...migrationEnv,
    ...migration.env,
    PATH: [...migration.pathDirs, migrationEnv.PATH].join(";"),
  };
  // A missing or blank injected value must stop before any schema change, with actionable guidance.
  for (const value of [undefined, "", "   "]) {
    const missing = { ...migrationProcessEnv };
    if (value === undefined) delete missing.DATABASE_URL;
    else missing.DATABASE_URL = value;
    r = await command(migration.args, release, missing);
    assert(
      `npm migration rejects ${value === undefined ? "missing" : value === "" ? "empty" : "whitespace"} DATABASE_URL`,
      r.code !== 0 &&
        r.tail.includes("DATABASE_URL") &&
        r.tail.includes("Application internals"),
    );
  }
  assert(
    "rejected migrations leave the database untouched",
    !(
      await appDb.query(
        "SELECT to_regclass('public.schema_migrations') AS table_name",
      )
    ).rows[0].table_name,
  );
  r = await command(migration.args, release, migrationProcessEnv);
  assert(
    "detected npm migrations run with Nexus wiring and restricted credentials",
    r.code === 0,
    r.code === 0 ? "" : r.tail,
  );
  r = await command(
    ["apps/server/dist/validate-config.js"],
    release,
    environment(0),
  );
  assert(
    "configuration validation succeeds with injected environment",
    r.code === 0,
  );
  const a = await start(release);
  const state = await (await request(a, "/ready")).json();
  assert(
    "readiness verifies PostgreSQL, schema, storage and Studio",
    state.ready && state.database.engine === "postgresql" && state.studio,
  );
  const html = await (await request(a, "/")).text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
    (m) => m[1],
  );
  assert("Studio HTML references compiled assets", assets.length >= 2);
  for (const asset of assets)
    assert(
      "Studio asset served: " + asset,
      (await request(a, asset)).status === 200,
    );
  // Seed persistent account through the actual HTTP setup route, without printing its secrets.
  let code;
  for (let i = 0; i < 20 && !code; i++) {
    try {
      code = readFileSync(join(storage, "setup-code.txt"), "utf8").trim();
    } catch {}
    if (!code) await pause(100);
  }
  const setup = await request(a, "/api/studio/setup", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nexus-llm": "studio" },
    body: JSON.stringify({
      setupCode: code,
      username: "release-owner",
      password: randomBytes(24).toString("hex"),
      workspaceName: "Release acceptance",
      displayName: "Release Owner",
    }),
  });
  assert(
    "administrator setup succeeds in the compiled release",
    setup.status === 200,
  );
  const cookie = setup.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const studioHeaders = {
    cookie,
    "x-nexus-llm": "studio",
    "content-type": "application/json",
  };
  const unifiedJson = async (instance, path, method = "GET", body) => {
    const response = await request(instance, path, {
      method,
      headers: studioHeaders,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new Error(
        `Unified release request failed: ${path} (HTTP ${response.status})`,
      );
    return response.json();
  };
  const unifiedCatalog = await unifiedJson(a, "/api/studio/skills");
  assert(
    "compiled skill catalog exposes configured limits and unavailable modalities",
    unifiedCatalog.skills.some(
      (s) => s.id === "export" && s.availability === "available",
    ) &&
      unifiedCatalog.skills.some(
        (s) => s.id === "ocr" && s.availability === "needs_setup",
      ),
  );
  const unifiedProject = await unifiedJson(
    a,
    "/api/studio/projects/build",
    "POST",
    {
      purpose: {
        name: "Release policy project",
        description: "Answer approved refund policy questions",
        templateId: "company_policies",
      },
      // This original compiled rehearsal intentionally verifies model-free legacy source extraction.
      // Real semantic classifications and published inference are exercised by studio2.browser.test.ts.
      config: { boundaries: { mode: "strict", semanticValidation: false } },
    },
  );
  await unifiedJson(
    a,
    `/api/studio/knowledge/${unifiedProject.knowledge_base_id}/text`,
    "POST",
    {
      title: "Release refund policy",
      text: "Refunds are accepted within 45 days with the original receipt.",
    },
  );
  const readUnifiedProject = (instance) =>
    unifiedJson(instance, `/api/studio/projects/${unifiedProject.id}`);
  let unifiedIndexed = false;
  for (let i = 0; i < 120 && !unifiedIndexed; i++) {
    const current = await readUnifiedProject(a);
    unifiedIndexed = current.documents.some((d) => d.status === "indexed");
    if (!unifiedIndexed) await pause(250);
  }
  assert(
    "compiled project builder creates associated knowledge and indexes its actual source",
    unifiedIndexed,
  );
  const unifiedPublication = await unifiedJson(
    a,
    `/api/studio/agents/${unifiedProject.agent_id}/publish`,
    "POST",
    { createKey: true },
  );
  const readUnifiedPolicy = async (instance) => {
    const response = await request(
      instance,
      `/agents/${unifiedProject.agent.slug}/v1/chat/completions`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: `Bearer ${unifiedPublication.key}`,
        },
        body: JSON.stringify({
          messages: [{ role: "user", content: "What is the refund policy?" }],
        }),
      },
    );
    if (!response.ok)
      throw new Error(`Published policy returned HTTP ${response.status}`);
    return response.json();
  };
  const unifiedAnswer = await readUnifiedPolicy(a);
  assert(
    "compiled published project answers from current sources with scoped-key citations",
    unifiedAnswer.choices?.[0]?.message.content.includes("45 days") &&
      unifiedAnswer.nexus?.citations?.length > 0,
  );
  const unifiedExport = await unifiedJson(
    a,
    "/api/studio/skills/execute",
    "POST",
    {
      id: "export",
      input: {
        format: "pdf",
        title: "Release policy report",
        text: "Measured local export from the compiled release.",
      },
    },
  );
  const readUnifiedFile = async (instance) => {
    const response = await request(instance, unifiedExport.files[0].url, {
      headers: { cookie },
    });
    if (!response.ok)
      throw new Error(`Private export returned HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  };
  const unifiedPdf = await readUnifiedFile(a);
  assert(
    "compiled export worker generates an actual private PDF with packaged fonts",
    unifiedPdf.subarray(0, 4).toString() === "%PDF" &&
      createHash("sha256").update(unifiedPdf).digest("hex") ===
        unifiedExport.files[0].sha256,
  );
  await unifiedJson(a, "/api/studio/skills/preferences", "PUT", {
    timeZone: "America/New_York",
    researchEnabled: false,
  });
  const unifiedReminder = await unifiedJson(
    a,
    "/api/studio/reminders",
    "POST",
    {
      title: "Review restored policy",
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      confirm: true,
    },
  );
  assert(
    "compiled reviewed reminder creation records a private future reminder",
    !!unifiedReminder.id,
  );
  const configuration = async (instance) =>
    (
      await request(instance, "/api/studio/system/assistant/configuration", {
        headers: { cookie },
      })
    ).json();
  const initialConfiguration = await configuration(a);
  const configurationApplied = await request(
    a,
    "/api/studio/system/assistant/configuration",
    {
      method: "POST",
      headers: studioHeaders,
      body: JSON.stringify({
        action: "apply",
        revision: initialConfiguration.revision,
        confirm: true,
      }),
    },
  );
  const approvedConfiguration = await configuration(a);
  assert(
    "compiled guided configuration applies reviewed CPU settings and preserves undo",
    configurationApplied.status === 200 &&
      approvedConfiguration.current.accelerator === "cpu" &&
      approvedConfiguration.current.chatSlots === 1 &&
      !!approvedConfiguration.undo?.id,
  );
  const toolSecret = randomBytes(24).toString("hex");
  const toolResponse = await request(a, "/api/studio/integrations", {
    method: "POST",
    headers: studioHeaders,
    body: JSON.stringify({
      name: "Release API fixture",
      description: "Stored configuration only; no external request is made.",
      endpoint: "https://api.example.com/catalogue",
      queryKeys: ["q"],
      bearerToken: toolSecret,
      approved: true,
    }),
  });
  const tool = await toolResponse.json();
  const listTools = async (instance) =>
    (
      await request(instance, "/api/studio/integrations", {
        headers: { cookie },
      })
    ).json();
  const listedTools = await listTools(a);
  const candidates = await request(a, "/api/studio/training/candidates", {
    headers: { cookie },
  });
  assert(
    "compiled private training candidates require authentication and start empty",
    candidates.status === 200 &&
      (await candidates.json()).length === 0 &&
      (await request(a, "/api/studio/training/candidates")).status === 401,
  );
  const trainingStatus = await (
    await request(a, "/api/studio/training", { headers: { cookie } })
  ).json();
  assert(
    "compiled training release includes three pinned bases and isolated optional GPU runtime",
    trainingStatus.bases?.length === 3 &&
      trainingStatus.bases.some(
        (base) => base.id === "qwen2.5-1.5b-instruct",
      ) &&
      trainingStatus.gpuRuntime?.device === "cuda" &&
      trainingStatus.gpuRuntime?.ready === false,
  );
  const routingList = await request(a, "/api/studio/chat/routing", {
    headers: { cookie },
  });
  const tuningView = await request(a, "/api/studio/system/assistant/tuning", {
    headers: { cookie },
  });
  const tuningState = await tuningView.json();
  assert(
    "compiled CPU tuning exposes only authenticated diagnostics before measurement",
    tuningView.status === 200 &&
      tuningState.result === null &&
      tuningState.running === false &&
      (await request(a, "/api/studio/system/assistant/tuning")).status === 401,
  );
  assert(
    "compiled measured-routing choices require authentication and start empty",
    routingList.status === 200 &&
      (await routingList.json()).length === 0 &&
      (await request(a, "/api/studio/chat/routing")).status === 401,
  );
  const storedTool = (
    await appDb.query(
      "SELECT credential,tenant_id,created_by FROM http_integrations WHERE id=$1",
      [tool.id],
    )
  ).rows[0];
  assert(
    "compiled API configuration encrypts credentials and omits them from listings",
    toolResponse.status === 200 &&
      listedTools[0]?.id === tool.id &&
      listedTools[0]?.authenticated === true &&
      !!storedTool?.credential &&
      !storedTool.credential.includes(toolSecret) &&
      !JSON.stringify(listedTools).includes(toolSecret) &&
      !JSON.stringify(listedTools).includes(storedTool.credential),
  );
  // A real independent source database in the disposable cluster, with column-level read grants.
  const lookupPassword = randomBytes(24).toString("hex");
  await admin.query(
    `CREATE ROLE nxllm_lookup_reader LOGIN PASSWORD '${lookupPassword}'`,
  );
  await admin.query("CREATE DATABASE nxllm_lookup");
  const sourceAdminUrl = new URL(process.env.NXLLM_TEST_DATABASE_URL);
  sourceAdminUrl.pathname = "/nxllm_lookup";
  const sourceDb = new pg.Client({ connectionString: sourceAdminUrl.href });
  await sourceDb.connect();
  try {
    await sourceDb.query(
      "CREATE TABLE inventory(company text,sku text,stock integer,private_note text)",
    );
    await sourceDb.query(
      "INSERT INTO inventory VALUES('A','fixture',17,'private'),('B','fixture',42,'private')",
    );
    await sourceDb.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await sourceDb.query("GRANT USAGE ON SCHEMA public TO nxllm_lookup_reader");
    await sourceDb.query(
      "GRANT SELECT(company,sku,stock) ON inventory TO nxllm_lookup_reader",
    );
  } finally {
    await sourceDb.end();
  }
  const lookupUrl = new URL(sourceAdminUrl);
  lookupUrl.username = "nxllm_lookup_reader";
  lookupUrl.password = lookupPassword;
  const lookupResponse = await request(a, "/api/studio/database-tools", {
    method: "POST",
    headers: studioHeaders,
    body: JSON.stringify({
      name: "Release inventory",
      description: "Read only company A inventory",
      connectionUrl: lookupUrl.href,
      transport: "loopback",
      approved: true,
      lookup: {
        schema: "public",
        table: "inventory",
        columns: ["sku", "stock"],
        filterColumns: ["sku"],
        fixedFilters: { company: "A" },
        maxRows: 5,
      },
    }),
  });
  const lookup = await lookupResponse.json();
  const listLookups = async (instance) =>
    (
      await request(instance, "/api/studio/database-tools", {
        headers: { cookie },
      })
    ).json();
  const readLookup = async (instance) =>
    (
      await request(instance, `/api/studio/database-tools/${lookup.id}/test`, {
        method: "POST",
        headers: studioHeaders,
        body: JSON.stringify({ query: { sku: "fixture" } }),
      })
    ).json();
  const lookedUp = await readLookup(a),
    listedLookups = await listLookups(a);
  const storedLookup = (
    await appDb.query("SELECT credential FROM database_tools WHERE id=$1", [
      lookup.id,
    ])
  ).rows[0];
  assert(
    "compiled database lookup applies fixed scope using a real restricted PostgreSQL login",
    lookupResponse.status === 200 &&
      lookedUp.rows?.length === 1 &&
      lookedUp.rows[0].stock === "17",
  );
  assert(
    "compiled database lookup encrypts its connection and keeps it out of listings",
    listedLookups.length === 1 &&
      !!storedLookup?.credential &&
      !storedLookup.credential.includes(lookupPassword) &&
      !JSON.stringify(listedLookups).includes(lookupPassword) &&
      !JSON.stringify(listedLookups).includes(storedLookup.credential) &&
      (await request(a, "/api/studio/database-tools")).status === 401,
  );
  const listMcp = async (instance) =>
    (
      await request(instance, "/api/studio/mcp", { headers: { cookie } })
    ).json();
  assert(
    "compiled MCP integration starts with a private empty listing",
    (await listMcp(a)).length === 0,
  );
  // A database fixture isolates release/restore checks from external provider availability.
  // Wire protocol and live provider checks are recorded separately; no tool call is simulated here.
  const mcpDefinition = JSON.stringify({
    name: "release_read",
    description: "Read release fixture",
    inputSchema: { type: "object", additionalProperties: false },
    annotations: { readOnlyHint: true },
    execution: {},
  });
  const mcpHash = createHash("sha256").update(mcpDefinition).digest("hex");
  await appDb.query(
    "INSERT INTO mcp_servers(id,tenant_id,created_by,name,endpoint,credential,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [
      "mcp_release_fixture",
      storedTool.tenant_id,
      storedTool.created_by,
      "MCP release fixture",
      "https://example.com/mcp",
      storedTool.credential,
      new Date().toISOString(),
    ],
  );
  await appDb.query(
    "INSERT INTO mcp_tools(id,server_id,name,definition,definition_hash,supported) VALUES($1,$2,$3,$4,$5,1)",
    [
      "mcpt_release_fixture",
      "mcp_release_fixture",
      "release_read",
      mcpDefinition,
      mcpHash,
    ],
  );
  const approveMcp = await request(
    a,
    "/api/studio/mcp/mcp_release_fixture/approval",
    {
      method: "POST",
      headers: studioHeaders,
      body: JSON.stringify({
        tools: [{ id: "mcpt_release_fixture", definitionHash: mcpHash }],
        confirmReadOnly: true,
      }),
    },
  );
  const reviewedMcp = await listMcp(a);
  assert(
    "compiled MCP approval preserves private credential and reviewed definition",
    approveMcp.status === 200 &&
      reviewedMcp[0]?.tools[0]?.approved === 1 &&
      reviewedMcp[0]?.authenticated === true &&
      !JSON.stringify(reviewedMcp).includes(toolSecret) &&
      !JSON.stringify(reviewedMcp).includes(storedTool.credential),
  );
  const memorySources = [];
  for (const content of [
    "My refund window is 30 days.",
    "My refund window is 60 days.",
  ]) {
    const response = await request(a, "/api/studio/memory", {
      method: "POST",
      headers: studioHeaders,
      body: JSON.stringify({ content, scope: "user" }),
    });
    if (response.status !== 200)
      throw new Error("Memory fixture creation failed.");
    memorySources.push(await response.json());
  }
  // This verifies a manually reviewed mutation/restore, not embedding quality (measured separately).
  const memoryReviewHash = createHash("sha256")
    .update(
      JSON.stringify(
        [...memorySources]
          .sort((left, right) => left.id.localeCompare(right.id))
          .map((memory) => [
            memory.id,
            memory.content,
            memory.updatedAt,
            memory.validUntil,
            memory.importance,
            memory.kind,
            memory.status,
          ]),
      ),
    )
    .digest("hex");
  const reconciledResponse = await request(a, "/api/studio/memory/reconcile", {
    method: "POST",
    headers: studioHeaders,
    body: JSON.stringify({
      ids: memorySources.map((memory) => memory.id),
      revision: memoryReviewHash,
      content: "My refund window is 30 days.",
      confirm: true,
    }),
  });
  const reconciled = await reconciledResponse.json();
  const memoryHistory = async (instance) =>
    (
      await request(instance, "/api/studio/memory/reconciliations", {
        headers: { cookie },
      })
    ).json();
  const reviewedMemory = await memoryHistory(a);
  assert(
    "compiled memory reconciliation records approved fact and archives its sources",
    reconciledResponse.status === 200 &&
      reviewedMemory[0]?.memory.id === reconciled.memory?.id &&
      reviewedMemory[0]?.sources.length === 2 &&
      reviewedMemory[0].sources.every((source) => source.status === "archived"),
  );
  const projectResponse = await request(a, "/api/studio/projects", {
    method: "POST",
    headers: studioHeaders,
    body: JSON.stringify({ name: "Release source" }),
  });
  assert(
    "private coding project created in the compiled release",
    projectResponse.status === 200,
  );
  const project = await projectResponse.json();
  const snapshotSource = "export const add = (a:number,b:number) => a - b;\n";
  const form = new FormData();
  form.append(
    "file",
    new Blob([
      zipSync({
        "math.ts": strToU8(snapshotSource),
        "math.test.ts": strToU8(
          "import {test,assert} from 'nexus:test'; import {add} from './math.js'; test('addition',()=>assert.equal(add(2,3),5));",
        ),
      }),
    ]),
    "source.zip",
  );
  const imported = await request(
    a,
    `/api/studio/projects/${project.id}/repository`,
    {
      method: "POST",
      headers: { cookie, "x-nexus-llm": "studio" },
      body: form,
    },
  );
  assert(
    "compiled repository parser and runtime TypeScript dependency work",
    imported.status === 200,
  );
  const repository = await imported.json();
  const testHistory = async (instance) =>
    (
      await request(instance, `/api/studio/coding/${repository.id}/tests`, {
        headers: { cookie },
      })
    ).json();
  async function executeTests(instance, revision) {
    const queued = await request(
      instance,
      `/api/studio/coding/${repository.id}/tests`,
      {
        method: "POST",
        headers: studioHeaders,
        body: JSON.stringify({ revision, entries: ["math.test.ts"] }),
      },
    );
    if (queued.status !== 200)
      throw new Error("Compiled test submission failed");
    const job = await queued.json();
    for (let i = 0; i < 160; i++) {
      const run = (await testHistory(instance)).runs.find(
        (r) => r.id === job.id,
      );
      if (run && !["queued", "running"].includes(run.status)) return run;
      await pause(250);
    }
    throw new Error("Compiled isolated test job timed out");
  }
  const failedTest = await executeTests(a, 1);
  assert(
    "compiled WebAssembly test runner records a real assertion failure",
    failedTest.status === "succeeded" &&
      failedTest.result?.passed === false &&
      failedTest.result?.assertions === 1,
  );
  const readSource = async (instance) =>
    (
      await request(
        instance,
        `/api/studio/coding/${repository.id}/file?path=math.ts`,
        { headers: { cookie } },
      )
    ).json();
  const before = await readSource(a);
  const revised = snapshotSource.replace("a - b", "a + b");
  const proposal = await (
    await request(a, `/api/studio/coding/${repository.id}/changes`, {
      method: "POST",
      headers: studioHeaders,
      body: JSON.stringify({
        revision: 1,
        edits: [
          { path: "math.ts", beforeSha: before.sha256, content: revised },
        ],
      }),
    })
  ).json();
  const approval = await request(
    a,
    `/api/studio/coding/${repository.id}/changes/${proposal.id}/decision`,
    {
      method: "POST",
      headers: studioHeaders,
      body: JSON.stringify({ apply: true }),
    },
  );
  assert(
    "compiled release applies a reviewed source patch",
    approval.status === 200 && (await readSource(a)).content === revised,
  );
  const passedTest = await executeTests(a, 2);
  assert(
    "compiled WebAssembly tests pass only after the reviewed fix",
    passedTest.result?.passed === true &&
      passedTest.result?.assertions === 1 &&
      passedTest.result?.snapshotSha256 !== failedTest.result?.snapshotSha256,
  );
  const scienceFiles = [];
  let runCompiledScience;
  if (studio2) {
    const project = await unifiedJson(a, "/api/studio/projects/build", "POST", {
      purpose: {
        name: "Release data science",
        description: "Analyze approved stock",
        templateId: "business_intelligence",
      },
      config: { tools: ["science", "database"], databaseToolIds: [lookup.id] },
    });
    runCompiledScience = async (instance, language) => {
      const response = await fetch(
        instance.base + "/api/studio/skills/execute",
        {
          method: "POST",
          headers: studioHeaders,
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify({
            id: "science",
            projectId: project.id,
            input: {
              databaseToolId: lookup.id,
              language,
              question: "Compute approved stock total.",
              code:
                language === "python"
                  ? "import pandas as pd\nd=pd.read_csv('/input/data.csv')\nprint('Approved stock:',int(d.stock.sum()))\nd.to_csv('approved.csv',index=False)"
                  : "d <- read.csv('/input/data.csv'); cat('Approved stock:',sum(d$stock)); write.csv(d,'approved.csv',row.names=FALSE)",
            },
          }),
        },
      );
      const result = await response.json();
      assert(
        `compiled ${language} sandbox executes an authorized database analysis`,
        response.ok &&
          result.text?.includes("Approved stock: 17") &&
          result.data?.ok,
      );
      const file = result.files.find((f) => f.filename === "approved.csv");
      const bytes = Buffer.from(
        await (
          await request(instance, file.url, { headers: { cookie } })
        ).arrayBuffer(),
      );
      assert(
        `compiled ${language} download contains only authorized rows`,
        bytes.toString().includes("17") && !/42|private/.test(bytes.toString()),
      );
      return { url: file.url, bytes };
    };
    for (const language of ["python", "r"])
      scienceFiles.push(await runCompiledScience(a, language));
  }
  writeFileSync(join(storage, "persistence-probe.txt"), "release persistence");
  await pause(1800);
  const ownerA = await owner();
  assert("first release owns the scheduler lease", !!ownerA);
  const second = join(work, "releases", "2");
  cpSync(release, second, { recursive: true });
  const b = await start(second);
  await pause(1800);
  assert(
    "overlapping releases share one job leader",
    (await owner()) === ownerA && (await request(a, "/health")).status === 200,
  );
  await stop(a.p);
  for (let i = 0; i < 70 && (await owner()) === ownerA; i++) await pause(250);
  assert(
    "replacement release takes over after process-tree stop",
    !!(await owner()) && (await owner()) !== ownerA,
  );
  await stop(b.p);
  const restarted = await start(second);
  assert(
    "forced restart preserves users and private storage",
    (await appDb.query("SELECT count(*)::int AS n FROM users")).rows[0].n ===
      1 &&
      readFileSync(join(storage, "persistence-probe.txt"), "utf8") ===
        "release persistence",
  );
  await stop(restarted.p);
  const rollback = await start(release);
  assert(
    "prior release restarts against the migrated database",
    (await request(rollback, "/health")).status === 200,
  );
  await stop(rollback.p);
  // A real pg_dump/pg_restore rehearsal into a separate database; this is not a Nexus backup claim.
  const pgBin =
    process.env.NXLLM_TEST_PG_BIN || "C:/Program Files/PostgreSQL/18/bin";
  const databaseEnv = {
    ...process.env,
    PGHOST: dbUrl.hostname,
    PGPORT: dbUrl.port,
    PGUSER: "nxllm_release",
    PGPASSWORD: password,
  };
  const dump = join(work, "database.dump");
  r = spawnSync(
    join(pgBin, "pg_dump.exe"),
    ["--format=custom", "--file", dump, "--dbname=nxllm_release"],
    { env: databaseEnv, windowsHide: true, encoding: "utf8" },
  );
  assert("PostgreSQL backup created", r.status === 0);
  await query("CREATE DATABASE nxllm_restore OWNER nxllm_release");
  r = spawnSync(
    join(pgBin, "pg_restore.exe"),
    ["--exit-on-error", "--dbname=nxllm_restore", dump],
    { env: databaseEnv, windowsHide: true, encoding: "utf8" },
  );
  assert("PostgreSQL backup restores into a separate database", r.status === 0);
  const restoreUrl = new URL(dbUrl);
  restoreUrl.pathname = "/nxllm_restore";
  const restored = await start(release, restoreUrl.href);
  if (studio2) {
    for (const file of scienceFiles) {
      const bytes = Buffer.from(
        await (
          await request(restored, file.url, { headers: { cookie } })
        ).arrayBuffer(),
      );
      assert(
        "restored data-science download remains byte-identical and private",
        bytes.equals(file.bytes) &&
          (await request(restored, file.url)).status === 401,
      );
    }
    await runCompiledScience(restored, "python");
    await runCompiledScience(restored, "r");
  }
  assert(
    "restored database retains initialized workspace",
    !(await (await request(restored, "/api/studio/session")).json())
      .setupRequired,
  );
  const restoredProject = await readUnifiedProject(restored);
  const restoredPolicy = await readUnifiedPolicy(restored);
  assert(
    "restored unified project retains published configuration, indexed source and scoped API access",
    restoredProject.agent.status === "published" &&
      restoredProject.documents[0]?.status === "indexed" &&
      restoredPolicy.choices?.[0]?.message.content.includes("45 days") &&
      restoredPolicy.nexus?.citations?.length > 0,
  );
  assert(
    "restored generated file has byte-identical private PDF contents",
    (await readUnifiedFile(restored)).equals(unifiedPdf),
  );
  const restoredSkillSettings = await unifiedJson(
    restored,
    "/api/studio/skills",
  );
  const restoredReminders = await unifiedJson(
    restored,
    "/api/studio/reminders",
  );
  assert(
    "restored skill preferences and reviewed reminders survive PostgreSQL backup and restore",
    restoredSkillSettings.preferences.timeZone === "America/New_York" &&
      restoredReminders.some((r) => r.id === unifiedReminder.id),
  );
  assert(
    "restored database retains private source and approved changes",
    (await readSource(restored)).content === revised,
  );
  const restoredTools = await listTools(restored);
  const restoredTests = await testHistory(restored);
  assert(
    "restored database retains private revision-bound isolated test evidence",
    restoredTests.runs.length === 2 &&
      restoredTests.runs[0].result?.passed === true &&
      restoredTests.runs[1].result?.passed === false,
  );
  const restoredMcp = await listMcp(restored);
  const restoredMemory = await memoryHistory(restored);
  const restoredLookups = await listLookups(restored),
    restoredLookupResult = await readLookup(restored);
  assert(
    "restored database lookup retains encrypted credentials, approved scope and real source access",
    restoredLookups[0]?.id === lookup.id &&
      restoredLookupResult.rows?.length === 1 &&
      restoredLookupResult.rows[0].stock === "17" &&
      !JSON.stringify(restoredLookups).includes(lookupPassword),
  );
  const revokedLookup = await request(
    restored,
    `/api/studio/database-tools/${lookup.id}`,
    { method: "DELETE", headers: studioHeaders },
  );
  assert(
    "restored database lookup can be revoked and no longer used",
    revokedLookup.status === 200 &&
      (await listLookups(restored)).length === 0 &&
      (
        await request(
          restored,
          `/api/studio/database-tools/${lookup.id}/test`,
          {
            method: "POST",
            headers: studioHeaders,
            body: JSON.stringify({ query: {} }),
          },
        )
      ).status === 404,
  );
  assert(
    "restored database retains memory reconciliation and archived source history",
    restoredMemory[0]?.memory.id === reconciled.memory?.id &&
      restoredMemory[0]?.sources.length === 2 &&
      restoredMemory[0].sources.every(
        (source) => source.status === "archived" && source.content,
      ),
  );
  const deletedSource = await request(
    restored,
    `/api/studio/memory/${memorySources[0].id}`,
    { method: "DELETE", headers: studioHeaders },
  );
  const afterDeletion = await memoryHistory(restored);
  assert(
    "deleting an archived memory removes its text from reconciliation history",
    deletedSource.status === 200 &&
      afterDeletion[0]?.sources.some(
        (source) =>
          source.id === memorySources[0].id &&
          source.content === null &&
          source.status === "deleted",
      ),
  );
  assert(
    "restored database retains approved MCP tools without exposing credentials",
    restoredMcp[0]?.tools[0]?.definition_hash === mcpHash &&
      restoredMcp[0]?.tools[0]?.approved === 1 &&
      restoredMcp[0]?.authenticated === true &&
      !JSON.stringify(restoredMcp).includes(toolSecret) &&
      !JSON.stringify(restoredMcp).includes(storedTool.credential),
  );
  const revokeMcp = await request(
    restored,
    "/api/studio/mcp/mcp_release_fixture",
    { method: "DELETE", headers: studioHeaders },
  );
  assert(
    "restored MCP connection can be revoked through the compiled release",
    revokeMcp.status === 200 && (await listMcp(restored)).length === 0,
  );
  const restoredConfiguration = await configuration(restored);
  assert(
    "restored database retains approved resource settings and undo history",
    JSON.stringify(restoredConfiguration.current) ===
      JSON.stringify(approvedConfiguration.current) &&
      restoredConfiguration.undo?.id === approvedConfiguration.undo?.id,
  );
  const configurationUndone = await request(
    restored,
    "/api/studio/system/assistant/configuration",
    {
      method: "POST",
      headers: studioHeaders,
      body: JSON.stringify({
        action: "undo",
        revision: restoredConfiguration.revision,
        undoId: restoredConfiguration.undo.id,
        confirm: true,
      }),
    },
  );
  assert(
    "restored configuration can be undone through the compiled release",
    configurationUndone.status === 200 &&
      JSON.stringify((await configuration(restored)).current) ===
        JSON.stringify(initialConfiguration.current),
  );
  assert(
    "restored database retains private API configuration",
    restoredTools.length === 1 &&
      restoredTools[0]?.id === tool.id &&
      restoredTools[0]?.authenticated === true &&
      !JSON.stringify(restoredTools).includes(toolSecret),
  );
  const revokedTool = await request(
    restored,
    `/api/studio/integrations/${tool.id}`,
    {
      method: "DELETE",
      headers: studioHeaders,
    },
  );
  assert(
    "restored API configuration can be revoked through the compiled release",
    revokedTool.status === 200 && (await listTools(restored)).length === 0,
  );
  await stop(restored.p);
} catch (error) {
  console.error("Release verification stopped:", error.message);
  process.exitCode = 1;
} finally {
  for (const p of children) await stop(p);
  await appDb?.end().catch(() => {});
  await admin.end().catch(() => {});
  writeFileSync(
    join(root, argv.includes("--phase10") ? "benchmarks/results/phase10-installation.json" : "infrastructure/nexus/last-simulation.json"),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        commit,
        node: process.version,
        database: "postgresql",
        nexusContract: contractEvidence,
        scope:
          "local disposable cluster; production Nexus provisioning/gateway/service account not exercised",
        studio2: studio2
          ? "Actual compiled Python/R against preinstalled pinned runtimes, restricted database input and private downloads before and after PostgreSQL restore"
          : "Optional installed-runtime checks not requested",
        results,
      },
      null,
      2,
    ) + "\n",
  );
  if (!argv.includes("--keep")) {
    if (scienceJunction) unlinkSync(safe(scienceJunction));
    const target = resolve(work);
    if (
      !target.startsWith(resolve(tmpdir()) + sep) ||
      !basename(target).startsWith("nxllm-nexus-pg-")
    )
      throw new Error("Unsafe cleanup target");
    rmSync(target, { recursive: true, force: true });
  }
  console.log(
    `${results.filter((r) => r.ok).length}/${results.length} checks passed`,
  );
}
