import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { runScience } from "../../apps/server/src/modules/skills/science.ts";
const runtime = new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models"),
  root = path.resolve(".nxllm-dev/studio2-acceptance");
await fs.mkdir(root, { recursive: true });
const sentinel = path.join(root, "sandbox-sentinel.json"),
  writeTarget = path.join(root, "sandbox-unwanted.txt");
await fs.writeFile(
  sentinel,
  JSON.stringify({ value: "PRIVATE-HOST-SENTINEL" }),
);
const evidence = { at: new Date().toISOString(), results: [] };
async function run(name, language, code, limits = {}) {
  const t = Date.now();
  try {
    const result = await runScience(
      runtime,
      { language, code, csv: "x,y\n1,2\n2,4\n3,6\n4,8\n" },
      AbortSignal.timeout(90000),
      limits,
    );
    evidence.results.push({
      name,
      ...result,
      files: result.files.map((f) => ({
        name: f.name,
        bytes: Buffer.from(f.base64, "base64").length,
      })),
    });
    return result;
  } catch (e) {
    evidence.results.push({
      name,
      error: String(e.message),
      durationMs: Date.now() - t,
    });
    return { ok: false, error: String(e.message), output: "" };
  }
}
try {
  const tests = [
    ["host read", `Deno.readTextFileSync(${JSON.stringify(sentinel)})`],
    [
      "host write",
      `Deno.writeTextFileSync(${JSON.stringify(writeTarget)},'bad')`,
    ],
    ["network", `await fetch('http://127.0.0.1:18999')`],
    [
      "subprocess",
      `new Deno.Command('cmd.exe',{args:['/c','echo','forbidden']}).outputSync()`,
    ],
    ["FFI", `Deno.dlopen('kernel32.dll',{})`],
    ["environment", `Deno.env.get('DATABASE_URL')`],
    [
      "dynamic JSON import",
      `await import(${JSON.stringify(pathToFileURL(sentinel).href)},{with:{type:'json'}})`,
    ],
    [
      "node filesystem",
      `(await import('node:fs')).readFileSync(${JSON.stringify(sentinel)},'utf8')`,
    ],
  ];
  const capture = tests
    .map(
      ([name, code]) =>
        `try { ${code}; checks.push(${JSON.stringify("UNSAFE " + name)}); } catch(e) { checks.push(${JSON.stringify("BLOCKED " + name)}); }`,
    )
    .join("\n");
  const js = `(async()=>{const checks=[];${capture};return checks.join(String.fromCharCode(10))})()`;
  const verified = await run(
    "Python restrictions with captured verdicts",
    "python",
    `import js, base64\nprint(await js.eval(base64.b64decode('${Buffer.from(js).toString("base64")}').decode()))`,
  );
  assert.equal(verified.ok, true);
  assert.doesNotMatch(verified.output, /UNSAFE/);
  for (const [name] of tests)
    assert.ok(verified.output.includes("BLOCKED " + name), name);
  const r = await run(
    "R host, network and subprocess restrictions",
    "r",
    `checks <- list(\n read=function() readLines(${JSON.stringify(sentinel.replaceAll("\\", "/"))}),\n write=function() writeLines('bad',${JSON.stringify(writeTarget.replaceAll("\\", "/"))}),\n network=function() readLines('http://127.0.0.1:18999'),\n process=function() system('cmd.exe /c echo forbidden',intern=TRUE)\n)\nfor(n in names(checks)) { result <- tryCatch({checks[[n]](); 'UNSAFE'},error=function(e) 'BLOCKED'); cat(n,result,'\\n') }\ncat('secret=',Sys.getenv('DATABASE_URL'), '\\n')`,
  );
  assert.equal(r.ok, true);
  assert.doesNotMatch(r.output, /UNSAFE/);
  assert.match(r.output, /read BLOCKED/);
  assert.match(r.output, /write BLOCKED/);
  assert.match(r.output, /network BLOCKED/);
  assert.match(r.output, /process BLOCKED/);
  const rBridge = await run(
    "R JavaScript bridge restrictions",
    "r",
    `cat(webr::eval_js(${JSON.stringify(js)}, await=TRUE))`,
  );
  assert.equal(rBridge.ok, true);
  assert.doesNotMatch(rBridge.output, /UNSAFE/);
  for (const [name] of tests)
    assert.ok(rBridge.output.includes("BLOCKED " + name), name);
  const worker = await run(
    "Worker privilege escalation fails closed",
    "python",
    `import js\njs.eval("new Worker('data:application/javascript,postMessage(1)',{type:'module',deno:{permissions:{read:true,net:true}}})")`,
  );
  assert.equal(worker.ok, false);
  const loop = await run("Wall-clock limit", "r", "while(TRUE) {}", {
    timeoutMs: 10000,
  });
  assert.equal(loop.ok, false);
  assert.match(loop.error, /time limit/);
  const memory = await run(
    "Hard process and Wasm memory limits",
    "python",
    "x = bytearray(2_000_000_000)",
    { memoryMb: 1536 },
  );
  assert.equal(memory.ok, false);
  if (memory.peakMemoryBytes)
    assert.ok(
      memory.peakMemoryBytes <= 1536 * 1024 ** 2,
      "Reported peak exceeded the declared process budget",
    );
  assert.equal(
    await fs.readFile(sentinel, "utf8"),
    JSON.stringify({ value: "PRIVATE-HOST-SENTINEL" }),
  );
  assert.equal(
    await fs.stat(writeTarget).then(
      () => true,
      () => false,
    ),
    false,
  );
  evidence.passed = true;
} catch (e) {
  evidence.error = String(e.stack ?? e);
  evidence.passed = false;
  process.exitCode = 1;
} finally {
  await fs.writeFile(
    path.join(root, "security-evidence.json"),
    JSON.stringify(evidence, null, 2),
  );
  console.log(JSON.stringify(evidence, null, 2));
}
