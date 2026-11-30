import { it, expect } from "vitest";
import {
  mkdtemp,
  rm,
  readFile,
  writeFile,
  symlink,
  unlink,
  mkdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { createServer } from "node:http";
import { unpackRuntime } from "../../apps/server/src/modules/skills/studio-runtime";
import {
  mediaKind,
  wavDuration,
  localMedia,
} from "../../apps/server/src/modules/skills/media";
import {
  completeSkill,
  skillUsage,
} from "../../apps/server/src/modules/skills/inference-budget";
import type { SkillScope } from "../../apps/server/src/modules/skills";
import type { WorkerLease } from "../../apps/server/src/modules/engine";
import { protectScienceCsv } from "../../apps/server/src/modules/skills/science";

it("neutralizes generated spreadsheet formulas while preserving numeric negatives and ordinary result bytes", async () => {
  const plain = Buffer.from("x,y\n1,-2\n3,4\n");
  expect((await protectScienceCsv(plain)).content.equals(plain)).toBe(true);
  const result = await protectScienceCsv(
    Buffer.from('name,value\n"a,b",=1+1\nminus,-3.5\nspace,"  @SUM(A1)"\n'),
  );
  expect(result.escapedCells).toBe(2);
  expect(result.content.toString()).toContain("'=1+1");
  expect(result.content.toString()).toContain("'  @SUM(A1)");
  expect(result.content.toString()).toContain('"-3.5"');
});

it("refuses runtime archive traversal, Windows drive paths and existing directory links", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nxllm-archive-")),
    outside = await mkdtemp(join(tmpdir(), "nxllm-outside-"));
  try {
    for (const name of [
      "../escape.txt",
      "C:/escape.txt",
      "sub/../../escape.txt",
      "sub\\escape.txt",
    ]) {
      await expect(
        unpackRuntime(
          Buffer.from(zipSync({ [name]: strToU8("bad") })),
          dir,
          "zip",
        ),
      ).rejects.toThrow(/Unsafe/);
    }
    await writeFile(join(outside, "keep.txt"), "unchanged");
    await symlink(outside, join(dir, "linked"), "junction");
    try {
      await expect(
        unpackRuntime(
          Buffer.from(zipSync({ "linked/keep.txt": strToU8("bad") })),
          dir,
          "zip",
        ),
      ).rejects.toThrow(/symbolic link/);
      expect(await readFile(join(outside, "keep.txt"), "utf8")).toBe(
        "unchanged",
      );
    } finally {
      await unlink(join(dir, "linked"));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
it("validates image signatures and rejects oversized, malformed or non-PCM audio before inference", () => {
  expect(() => mediaKind("fake.png", Buffer.from("not an image"))).toThrow(
    /match/,
  );
  expect(() => wavDuration(Buffer.from("RIFF"))).toThrow(/PCM/);
  const b = Buffer.alloc(44 + 16000 * 2);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(b.length - 44, 40);
  expect(wavDuration(b)).toBe(1);
  b.writeUInt32LE(b.length * 4, 40);
  expect(() => wavDuration(b)).toThrow(/truncated/);
});
it("releases the shared memory reservation when the task directory cannot be created", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nxllm-media-"));
  let released = false;
  try {
    await writeFile(join(dir, "not-a-directory"), "x");
    const ctx = {
      studioRuntimes: {
        root: join(dir, "not-a-directory"),
        describe: () => ({ ready: true }),
      },
      engine: {
        reserveExternal: async () => () => {
          released = true;
        },
      },
    };
    await expect(
      localMedia(
        ctx as never,
        "ocr",
        { filename: "x.png" },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    expect(released).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("shares generated-token accounting across copied skill scopes and never refunds a failed inference", async () => {
  const requests: number[] = [];
  let fail = false;
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const b of req) parts.push(b);
    const input = JSON.parse(Buffer.concat(parts).toString());
    requests.push(input.max_tokens);
    res.setHeader("Content-Type", "application/json");
    if (fail) {
      res.statusCode = 503;
      res.end(JSON.stringify({ error: { message: "test interruption" } }));
      return;
    }
    res.end(
      JSON.stringify({
        choices: [{ message: { content: "verified" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 40, total_tokens: 50 },
      }),
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const scope: SkillScope = {
        tenantId: "test",
        signal: new AbortController().signal,
        tokenBudget: 100,
      },
      lease = {
        baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        apiKey: "fixture",
      } as WorkerLease,
      params = {
        messages: [{ role: "user" as const, content: "hello" }],
        maxTokens: 80,
      };
    await completeSkill(scope, lease, params);
    expect(skillUsage(scope).completion_tokens).toBe(40);
    fail = true;
    await expect(completeSkill({ ...scope }, lease, params)).rejects.toThrow();
    expect(skillUsage(scope).completion_tokens).toBe(100);
    await expect(completeSkill(scope, lease, params)).rejects.toThrow(/budget/);
    expect(requests).toEqual([80, 60]);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
