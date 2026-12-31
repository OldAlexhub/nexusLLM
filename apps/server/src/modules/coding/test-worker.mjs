import { parentPort, workerData } from "node:worker_threads";
import ts from "typescript";
import { getQuickJS } from "quickjs-emscripten";

// This function's SOURCE runs exclusively inside QuickJS WebAssembly. No host
// callbacks, module loader, filesystem, network or environment are exposed.
function guest(files, entries) {
  "use strict";
  const stringify = JSON.stringify.bind(JSON),
    parse = JSON.parse.bind(JSON);
  const has = Function.call.bind(Object.prototype.hasOwnProperty);
  const equal = Object.is,
    text = String,
    Fn = Function;
  const tests = [],
    logs = [],
    cache = Object.create(null);
  let assertions = 0,
    failedAssertions = 0,
    logBytes = 0,
    running = false;
  function message(value) {
    return text(value?.message ?? value).slice(0, 1000);
  }
  function check(ok, description = "Assertion failed") {
    if (++assertions > 10000) throw new Error("Assertion limit exceeded");
    if (!ok) {
      failedAssertions++;
      throw new Error(text(description).slice(0, 1000));
    }
  }
  function deep(a, b) {
    if (equal(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object")
      return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a),
      other = Object.keys(b);
    return (
      keys.length === other.length &&
      keys.every((k) => has(b, k) && deep(a[k], b[k]))
    );
  }
  const assert = Object.assign((v, m) => check(Boolean(v), m), {
    ok: (v, m) => check(Boolean(v), m),
    equal: (a, b, m) =>
      check(equal(a, b), m ?? `Expected ${text(a)} to equal ${text(b)}`),
    strictEqual: (a, b, m) =>
      check(equal(a, b), m ?? `Expected ${text(a)} to equal ${text(b)}`),
    deepEqual: (a, b, m) => check(deep(a, b), m ?? "Values differ"),
    deepStrictEqual: (a, b, m) => check(deep(a, b), m ?? "Values differ"),
    throws: (fn, expected) => {
      let thrown = false,
        error;
      try {
        fn();
      } catch (e) {
        thrown = true;
        error = e;
      }
      check(
        thrown &&
          (expected === undefined ||
            (expected instanceof RegExp && expected.test(message(error)))),
        "Expected exception was not thrown",
      );
    },
    fail: (m) => check(false, m),
  });
  function test(name, fn) {
    if (running) throw new Error("Nested tests are unsupported");
    if (tests.length >= 100) throw new Error("Test limit exceeded");
    running = true;
    const before = assertions,
      failedBefore = failedAssertions;
    let error = null;
    try {
      if (typeof fn !== "function")
        throw new Error("A synchronous test function is required");
      const value = fn();
      if (value && typeof value.then === "function")
        throw new Error("Async tests are unsupported");
      if (assertions === before)
        throw new Error("A test must make at least one assertion");
      if (failedAssertions !== failedBefore)
        throw new Error("An assertion failed inside this test");
    } catch (e) {
      error = message(e);
    }
    running = false;
    tests.push({
      name: text(name).slice(0, 200),
      passed: error === null,
      assertions: assertions - before,
      error,
    });
  }
  const api = Object.freeze({ test, assert });
  Object.freeze(assert);
  Object.freeze(test);
  const consoleApi = Object.freeze(
    Object.fromEntries(
      ["log", "warn", "error", "info"].map((level) => [
        level,
        (...args) => {
          if (logBytes >= 4000) return;
          const line = args
            .map((v) => text(v))
            .join(" ")
            .slice(0, 4000 - logBytes);
          logs.push(line);
          logBytes += line.length + 1;
        },
      ]),
    ),
  );
  Object.defineProperty(globalThis, "console", { value: consoleApi });
  // Prevent source code from changing the harness's serialization/array helpers.
  for (const value of [
    Object,
    Array,
    Function,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    Map,
    Set,
    Promise,
  ]) {
    Object.freeze(value.prototype);
    Object.freeze(value);
  }
  Object.freeze(JSON);
  function resolve(from, specifier) {
    if (
      typeof specifier !== "string" ||
      specifier.length > 240 ||
      !specifier.startsWith(".") ||
      /[\\\x00-\x1f:]/.test(specifier)
    )
      throw new Error(
        "Only relative source imports and nexus:test are available",
      );
    const parts = from.split("/");
    parts.pop();
    for (const part of specifier.split("/")) {
      if (part === "..") {
        if (!parts.length) throw new Error("Import escapes the snapshot");
        parts.pop();
      } else if (part && part !== ".") parts.push(part);
    }
    const path = parts.join("/");
    const options = [
      path,
      path + ".ts",
      path + ".js",
      path + ".json",
      path + "/index.ts",
      path + "/index.js",
    ];
    if (path.endsWith(".js")) options.push(path.slice(0, -3) + ".ts");
    const found = options.find((p) => has(files, p));
    if (!found) throw new Error("Source import is unavailable: " + specifier);
    return found;
  }
  function load(path) {
    if (has(cache, path)) return cache[path].exports;
    if (!has(files, path)) throw new Error("Test entry is unavailable");
    const module = { exports: {} };
    cache[path] = module;
    const require = (specifier) => {
      if (specifier === "nexus:test") return api;
      if (specifier === "node:assert/strict") return assert;
      if (specifier === "node:test") return test;
      return load(resolve(path, specifier));
    };
    if (path.endsWith(".json")) module.exports = parse(files[path]);
    else
      new Fn("exports", "require", "module", files[path])(
        module.exports,
        require,
        module,
      );
    return module.exports;
  }
  let error = null;
  try {
    for (const entry of entries) load(entry);
    if (!tests.length)
      throw new Error("No tests ran; use test() from nexus:test");
  } catch (e) {
    error = message(e);
  }
  const result = Object.create(null);
  Object.assign(result, {
    passed:
      error === null && failedAssertions === 0 && tests.every((t) => t.passed),
    tests,
    assertions,
    logs,
    error,
  });
  return stringify(result);
}

let runtime, context;
try {
  const { files, entries } = workerData;
  if (workerData.typecheck) {
    // Restricted compiler host. Neither module resolution nor triple-slash
    // references may read host files, environment or ambient project types.
    const types =
      "interface Array<T>{length:number;[n:number]:T} interface String{length:number} interface Number{} interface Boolean{} interface Object{} interface Function{} interface IArguments{} interface RegExp{} interface CallableFunction{} interface NewableFunction{} declare function require(x:'nexus:test'):{test:(name:string,callback:()=>void)=>void,assert:{equal:(x:unknown,y:unknown)=>void,ok:(x:unknown)=>void}}";
    const virtual = new Map([
      ["sandbox.d.ts", types],
      ...files.map((f) => [f.path, f.content]),
    ]);
    const program = ts.createProgram(
      [...virtual.keys()],
      {
        types: [],
        strict: true,
        noEmit: true,
        noLib: true,
        noResolve: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
      {
        getSourceFile: (name, target) =>
          virtual.has(name)
            ? ts.createSourceFile(name, virtual.get(name), target)
            : undefined,
        getDefaultLibFileName: () => "sandbox.d.ts",
        writeFile: () => {},
        getCurrentDirectory: () => "",
        getDirectories: () => [],
        fileExists: (name) => virtual.has(name),
        readFile: (name) => virtual.get(name),
        getCanonicalFileName: (name) => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
      },
    );
    const e = ts
      .getPreEmitDiagnostics(program)
      .find((d) => d.category === ts.DiagnosticCategory.Error);
    if (e)
      throw Error(
        "TypeScript check failed. " +
          ts.flattenDiagnosticMessageText(e.messageText, " ").slice(0, 500),
      );
  }
  const compiled = Object.create(null);
  for (const file of files) {
    if (file.path.endsWith(".json")) {
      JSON.parse(file.content);
      compiled[file.path] = file.content;
      continue;
    }
    const output = ts.transpileModule(file.content, {
      fileName: file.path,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        isolatedModules: true,
      },
    });
    const error = output.diagnostics?.find(
      (d) => d.category === ts.DiagnosticCategory.Error,
    );
    if (error)
      throw new Error(
        `${file.path}: ${ts.flattenDiagnosticMessageText(error.messageText, " ").slice(0, 1000)}`,
      );
    compiled[file.path] = output.outputText;
  }
  const QuickJS = await getQuickJS();
  runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(32 * 1024 ** 2);
  runtime.setMaxStackSize(256 * 1024);
  const deadline = Date.now() + 2000;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  context = runtime.newContext();
  const result = context.evalCode(
    `(${guest.toString()})(${JSON.stringify(compiled)},${JSON.stringify(entries)})`,
    "nexus-test-harness.js",
  );
  if (result.error) {
    // Do not invoke user-defined getters while inspecting an error object.
    result.error.dispose();
    throw new Error(
      "Sandbox stopped: execution time, memory, stack or script error",
    );
  }
  let report;
  try {
    report = JSON.parse(context.getString(result.value));
  } finally {
    result.value.dispose();
  }
  if (runtime.hasPendingJob()) {
    report.passed = false;
    report.error = "Async work is unsupported; pending work was not executed";
  }
  parentPort.postMessage(report);
} catch (error) {
  parentPort.postMessage({
    passed: false,
    tests: [],
    assertions: 0,
    logs: [],
    error: String(error.message).slice(0, 1200),
  });
} finally {
  context?.dispose();
  runtime?.dispose();
}
