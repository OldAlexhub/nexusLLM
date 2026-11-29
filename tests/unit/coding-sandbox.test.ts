import { expect, it } from "vitest";
import {
  runSandbox,
  testSnapshot,
} from "../../apps/server/src/modules/coding/sandbox";

const run = (content: string) =>
  runSandbox([{ path: "test.ts", content }], ["test.ts"]);
it("executes actual TypeScript imports and JSON with assertion failures preserved", async () => {
  const files = [
    {
      path: "src/math.ts",
      content: "export const add=(a:number,b:number)=>a-b;",
    },
    { path: "values.json", content: "[2,3,5]" },
    {
      path: "src/math.test.ts",
      content: `import {test,assert} from 'nexus:test'; import {add} from './math.js'; import values from '../values.json'; test('addition',()=>assert.equal(add(values[0],values[1]),values[2]));`,
    },
  ];
  const fail = await runSandbox(files, ["src/math.test.ts"]);
  expect(fail.passed).toBe(false);
  expect(fail.tests[0]).toMatchObject({
    name: "addition",
    passed: false,
    assertions: 1,
  });
  files[0]!.content = files[0]!.content.replace("a-b", "a+b");
  const pass = await runSandbox(files, ["src/math.test.ts"]);
  expect(pass.passed).toBe(true);
  expect(pass.snapshotSha256).not.toBe(fail.snapshotSha256);
});
it("has no host globals, credentials, filesystem, network or package imports", async () => {
  const result =
    await run(`import {test,assert} from 'nexus:test'; test('isolation',()=>{
    for (const name of ['process','Buffer','fetch','WebSocket','Deno','Bun','setTimeout']) assert.equal(typeof globalThis[name],'undefined');
    for (const path of ['node:fs','node:child_process','https','../escape','C:/secrets']) assert.throws(()=>require(path));
    assert.equal(Function('return typeof process')(),'undefined');
  });`);
  expect(result.passed).toBe(true);
  expect(result.assertions).toBe(13);
});
it("refuses empty, async, syntactically invalid and swallowed failed tests", async () => {
  for (const source of [
    "export const x = 1;",
    `import {test} from 'nexus:test'; test('empty',()=>{});`,
    `import {test,assert} from 'nexus:test'; test('async',async()=>assert.ok(true));`,
    `import {test,assert} from 'nexus:test'; test('swallow',()=>{try{assert.equal(1,2)}catch{}});`,
    "export function broken( {",
  ])
    expect((await run(source)).passed).toBe(false);
});
it("bounds loops, allocations and logs without affecting later runs", async () => {
  const started = Date.now();
  expect((await run("while(true){}")).passed).toBe(false);
  expect(Date.now() - started).toBeLessThan(15000);
  expect(
    (await run("const a=[]; while(true) a.push(new Array(100000).fill(1));"))
      .passed,
  ).toBe(false);
  const result = await run(
    `import {test,assert} from 'nexus:test'; for(let i=0;i<10000;i++)console.log('x'.repeat(100)); test('healthy',()=>assert.ok(true));`,
  );
  expect(result.passed).toBe(true);
  expect(result.logs.join("\n").length).toBeLessThanOrEqual(4000);
});
it("cancels the worker and validates snapshot bounds before allocation", async () => {
  const controller = new AbortController();
  const pending = runSandbox(
    [{ path: "test.ts", content: "while(true){}" }],
    ["test.ts"],
    controller.signal,
  );
  setTimeout(() => controller.abort(), 25);
  await expect(pending).rejects.toThrow(/cancelled/);
  expect(() =>
    testSnapshot([{ path: "../outside.ts", content: "" }], ["../outside.ts"]),
  ).toThrow(/Unsafe/);
  expect(() =>
    testSnapshot(
      [{ path: "x.ts", content: " ".repeat(1024 ** 2 + 1) }],
      ["x.ts"],
    ),
  ).toThrow(/1 MiB/);
  expect(() =>
    testSnapshot([{ path: "x.ts", content: "" }], ["missing.ts"]),
  ).toThrow(/existing/);
});
