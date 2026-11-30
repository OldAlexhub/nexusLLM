import { chromium, type Browser, type Page } from "@playwright/test";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { testContext } from "../helpers";
import { buildServer } from "../../apps/server/src/http/server";
import { Projects } from "../../apps/server/src/modules/projects";

let env: Awaited<ReturnType<typeof testContext>>;
let app: Awaited<ReturnType<typeof buildServer>>, browser: Browser, page: Page;
let base: string,
  tenantId: string,
  kbId: string,
  projectId: string,
  memberCookie: string;
const headers = { "x-nexus-llm": "studio" };
const checks: object[] = [],
  errors: string[] = [];
const evidence: Record<string, unknown> = {};
const folder = ".nxllm-dev/knowledge-upload";

// Valid image-heavy PDF: 54 MB RGB image plus searchable text, all referenced by the page.
function imagePdf() {
  const image = Buffer.alloc(6000 * 3000 * 3, 180);
  const content =
    "BT /F1 12 Tf 50 150 Td (Large image policy: refunds within 45 days.) Tj ET\nq 300 0 0 120 0 0 cm /Im0 Do Q";
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> /XObject << /Im0 6 0 R >> >> /Contents 5 0 R >>",
    ),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
    Buffer.from(
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ),
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width 6000 /Height 3000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${image.length} >>\nstream\n`,
      ),
      image,
      Buffer.from("\nendstream"),
    ]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")],
    offsets: number[] = [];
  let length = parts[0]!.length;
  for (const [i, object] of objects.entries()) {
    offsets.push(length);
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      object,
      Buffer.from("\nendobj\n"),
    ]);
    parts.push(part);
    length += part.length;
  }
  parts.push(
    Buffer.from(
      `xref\n0 7\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n `).join("\n")}\ntrailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}
const docs = () => env.ctx.knowledge.documents(tenantId, kbId);
async function waitIndexed(count: number) {
  await expect
    .poll(
      async () => (await docs()).filter((d) => d.status === "indexed").length,
      { timeout: 60000 },
    )
    .toBe(count);
}
beforeAll(async () => {
  mkdirSync(folder, { recursive: true });
  env = await testContext();
  const tenant = await env.ctx.tenants.create("Bulk upload acceptance");
  tenantId = tenant.id;
  const owner = await env.ctx.identity.createUser({
    username: "bulk-owner",
    displayName: "Bulk owner",
    password: "disposable bulk upload acceptance",
    platformRole: "owner",
  });
  const member = await env.ctx.identity.createUser({
    username: "bulk-reader",
    displayName: "Bulk reader",
    password: "disposable bulk reader acceptance",
    platformRole: null,
  });
  await env.ctx.tenants.addMember(tenantId, member.id, "member");
  const session = await env.ctx.identity.createSession(owner.id, tenantId, {
    mfa: false,
    ip: null,
    userAgent: null,
  });
  const readSession = await env.ctx.identity.createSession(
    member.id,
    tenantId,
    { mfa: false, ip: null, userAgent: null },
  );
  memberCookie = `nxllm_session=${readSession.token}`;
  const project = await new Projects(env.ctx).create(tenantId, owner.id, {
    name: "Document library",
    description: "Answer using company sources.",
    templateId: "company_policies",
  });
  projectId = project.id;
  kbId = project.knowledge_base_id!;
  app = await buildServer(env.ctx);
  await app.listen({ host: "127.0.0.1", port: 0 });
  env.ctx.jobs.start(25);
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1380, height: 1000 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page
    .context()
    .addCookies([
      {
        name: "nxllm_session",
        value: session.token,
        url: base,
        httpOnly: true,
      },
    ]);
  await page.goto(`${base}/#Project:${projectId}:Knowledge`);
  await page.getByLabel("Project documents").waitFor();
});
afterEach(async (context) => {
  checks.push({ name: context.task.name, state: context.task.result?.state });
  if (context.task.result?.state === "fail") {
    await page?.screenshot({ path: `${folder}/failure.png`, fullPage: true });
    console.log((await page.locator("body").innerText()).slice(-3500));
  }
});
afterAll(async () => {
  writeFileSync(
    `${folder}/evidence.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        scope:
          "Real Edge uploads, disk storage, parser workers, PostgreSQL indexing and retrieval. Synthetic documents; no inference or training quality claims.",
        checks,
        errors,
        ...evidence,
      },
      null,
      2,
    ),
  );
  await browser?.close();
  await app?.close();
  await env?.cleanup();
});

it("uploads 32 documents in one selection, continues past an unsupported file, and retrieves the last source", async () => {
  const files = Array.from({ length: 32 }, (_, i) => ({
    name: `policy-${i}.txt`,
    mimeType: "text/plain",
    buffer: Buffer.from(
      `Policy ${i}. Collection item number ${i} covers warranty review. ${i === 31 ? "Zebracoral warranty lasts seventeen years." : "Keep the original receipt."}`,
    ),
  }));
  files.splice(15, 0, {
    name: "unsupported.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("Never execute uploaded content"),
  });
  await page.getByLabel("Project documents").setInputFiles(files);
  await page
    .getByText("32 of 33 files saved · 1 failed.", { exact: true })
    .waitFor({ timeout: 60000 });
  await waitIndexed(32);
  const hits = await env.ctx.knowledge.search(tenantId, [kbId], "Zebracoral");
  expect(hits.some((hit) => hit.text.includes("seventeen years"))).toBe(true);
  expect(
    await page.locator('.upload-queue li[data-state="failed"]').innerText(),
  ).toContain(".exe");
  evidence.batch = {
    selected: 33,
    indexed: 32,
    unsupported: 1,
    lastSourceRetrievable: true,
  };
  await page.screenshot({ path: `${folder}/bulk-upload.png`, fullPage: false });
});

it("saves browser upload settings, rejects only the oversized file, then retries and indexes an actual 54 MB PDF", async () => {
  await page.getByText("Upload settings", { exact: true }).click();
  await page.getByLabel("Maximum file size (MB)").fill("1");
  await page
    .getByRole("button", { name: "Save upload settings", exact: true })
    .click();
  await expect
    .poll(async () => (await env.ctx.knowledge.uploadSettings()).maxFileMb)
    .toBe(1);
  await page.getByRole("button", { name: "Clear upload list" }).click();
  const data = imagePdf();
  const pdfPath = join(env.dir, "large-image-policy.pdf");
  writeFileSync(pdfPath, data);
  const followPath = join(env.dir, "after-large.txt");
  writeFileSync(
    followPath,
    "The document after an oversized file still arrives.",
  );
  await page
    .getByLabel("Project documents")
    .setInputFiles([pdfPath, followPath]);
  await page
    .getByText("1 of 2 files saved · 1 failed.", { exact: true })
    .waitFor();
  expect(
    await page.locator('.upload-queue li[data-state="failed"]').innerText(),
  ).toContain("1 MB per-file");
  await waitIndexed(33);
  expect(
    (await docs()).some((d) => d.filename === "large-image-policy.pdf"),
  ).toBe(false);
  const stored = join(env.ctx.config.dataDir, "knowledge", tenantId);
  expect(readdirSync(stored)).toHaveLength(33); // Partial over-limit file was removed.
  await page.getByLabel("Maximum file size (MB)").fill("256");
  await page
    .getByRole("button", { name: "Save upload settings", exact: true })
    .click();
  await expect
    .poll(async () => (await env.ctx.knowledge.uploadSettings()).maxFileMb)
    .toBe(256);
  const start = Date.now();
  await page
    .getByRole("button", { name: "Retry failed files", exact: true })
    .click();
  await page
    .getByText("2 of 2 files saved.", { exact: true })
    .waitFor({ timeout: 60000 });
  await waitIndexed(34);
  const document = (await docs()).find(
    (d) => d.filename === "large-image-policy.pdf",
  )!;
  expect(document.size).toBe(data.length);
  expect(document.size).toBeGreaterThan(50 * 1024 ** 2);
  const hits = await env.ctx.knowledge.search(
    tenantId,
    [kbId],
    "refunds 45 days",
  );
  expect(
    hits.some(
      (hit) => hit.documentId === document.id && hit.text.includes("45 days"),
    ),
  ).toBe(true);
  evidence.largePdf = {
    bytes: data.length,
    transferAndIndexMs: Date.now() - start,
    indexed: true,
    retrieved: true,
  };
  await page.screenshot({
    path: `${folder}/large-upload.png`,
    fullPage: false,
  });
});

it("pauses a batch, resumes waiting files, cancels remaining transfers and deduplicates retries", async () => {
  await page.getByRole("button", { name: "Clear upload list" }).click();
  let unblock!: () => void;
  const gate = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  // Hold one real HTTP request to exercise pause/cancel deterministically; no response is fabricated.
  await page.route(
    "**/knowledge/*/documents",
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  const files = Array.from({ length: 3 }, (_, i) => ({
    name: `pause-${i}.txt`,
    mimeType: "text/plain",
    buffer: Buffer.from(`Pause acceptance document ${i}.`),
  }));
  await page.getByLabel("Project documents").setInputFiles(files);
  await page.getByRole("button", { name: "Pause after current file" }).click();
  unblock();
  await page
    .getByText("1 of 3 files saved · Paused.", { exact: true })
    .waitFor();
  expect(
    await page.locator('.upload-queue li[data-state="waiting"]').count(),
  ).toBe(2);
  await page.getByRole("button", { name: "Resume uploads" }).click();
  await page.getByText("3 of 3 files saved.", { exact: true }).waitFor();
  await page.getByLabel("Project documents").setInputFiles(files[0]!);
  await page.getByText("Already in this collection", { exact: true }).waitFor();
  await page.getByText("4 of 4 files saved.", { exact: true }).waitFor();
  expect(
    (await docs()).filter((d) => d.filename.startsWith("pause-")).length,
  ).toBe(3);

  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/knowledge/*/documents",
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByLabel("Project documents").setInputFiles(files);
  await page.getByRole("button", { name: "Cancel waiting files" }).click();
  release();
  await page.getByText("5 of 7 files saved.", { exact: true }).waitFor();
  expect(
    await page.locator('.upload-queue li[data-state="cancelled"]').count(),
  ).toBe(2);
});

it("cleans interrupted transfers, retains tenant/role/CSRF controls, and records parser errors without stopping the queue", async () => {
  const before = (await docs()).length;
  const entries = readdirSync(
    join(env.ctx.config.dataDir, "knowledge", tenantId),
  );
  await expect(
    env.ctx.knowledge.addDocument(tenantId, kbId, {
      filename: "interrupted.txt",
      mime: "text/plain",
      truncated: () => false,
      stream: Readable.from(
        (async function* () {
          yield Buffer.from("partial document");
          throw Error("connection lost");
        })(),
      ),
    }),
  ).rejects.toThrow("connection lost");
  expect((await docs()).length).toBe(before);
  expect(
    readdirSync(join(env.ctx.config.dataDir, "knowledge", tenantId)),
  ).toEqual(entries);
  expect(
    (
      await page.request.put(`${base}/api/studio/knowledge/upload-settings`, {
        data: { maxFileMb: 128 },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await app.inject({
        method: "PUT",
        url: "/api/studio/knowledge/upload-settings",
        headers: { ...headers, cookie: memberCookie },
        payload: { maxFileMb: 128 },
      })
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await page.request.put(`${base}/api/studio/knowledge/upload-settings`, {
        headers,
        data: { maxFileMb: 0 },
      })
    ).status(),
  ).toBe(400);
  const other = await env.ctx.tenants.create("Other isolated collection");
  const privateKb = await env.ctx.knowledge.create(other.id, "Private sources");
  expect(
    (
      await page.request.post(
        `${base}/api/studio/knowledge/${privateKb.id}/documents`,
        {
          headers,
          multipart: {
            files: {
              name: "private.txt",
              mimeType: "text/plain",
              buffer: Buffer.from("Private"),
            },
          },
        },
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await app.inject({
        method: "POST",
        url: `/api/studio/knowledge/${kbId}/documents`,
        headers: { ...headers, cookie: memberCookie },
      })
    ).statusCode,
  ).toBe(403);
  await page.getByLabel("Project documents").setInputFiles([
    {
      name: "broken.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("not a PDF"),
    },
    {
      name: "after-broken.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Parsing failure does not stop later documents."),
    },
  ]);
  await expect
    .poll(
      async () =>
        (await docs()).find((d) => d.filename === "broken.pdf")?.status,
    )
    .toBe("failed");
  await expect
    .poll(
      async () =>
        (await docs()).find((d) => d.filename === "after-broken.txt")?.status,
    )
    .toBe("indexed");
  expect(
    (await docs()).find((d) => d.filename === "broken.pdf")?.error,
  ).toBeTruthy();
  expect(errors).toEqual([]);
});

it("serializes concurrent duplicates, replaces a source only after successful indexing, and preserves failed-version history", async () => {
  const content = Buffer.from(
    "Concurrent upload source: blueharbor policy remains current.",
  );
  const upload = () =>
    env.ctx.knowledge.addDocument(tenantId, kbId, {
      filename: "concurrent.txt",
      mime: "text/plain",
      stream: Readable.from([content]),
      truncated: () => false,
    });
  const results = await Promise.all([upload(), upload()]);
  expect(results.filter((r) => r.duplicate)).toHaveLength(1);
  expect(new Set(results.map((r) => r.document.id)).size).toBe(1);
  const original = results[0]!.document;
  await expect
    .poll(
      async () =>
        (await env.ctx.knowledge.document(tenantId, original.id)).status,
    )
    .toBe("indexed");
  const failed = await env.ctx.knowledge.addDocument(
    tenantId,
    kbId,
    {
      filename: "bad-replacement.pdf",
      mime: "application/pdf",
      stream: Readable.from([Buffer.from("invalid PDF")]),
      truncated: () => false,
    },
    { replaces: original.id },
  );
  await expect
    .poll(
      async () =>
        (await env.ctx.knowledge.document(tenantId, failed.document.id)).status,
    )
    .toBe("failed");
  expect((await env.ctx.knowledge.document(tenantId, original.id)).status).toBe(
    "indexed",
  );
  expect(
    (await env.ctx.knowledge.search(tenantId, [kbId], "blueharbor")).some(
      (hit) => hit.documentId === original.id,
    ),
  ).toBe(true);
  const updated = await env.ctx.knowledge.addDocument(
    tenantId,
    kbId,
    {
      filename: "replacement.txt",
      mime: "text/plain",
      stream: Readable.from([
        Buffer.from("New blueharbor policy applies for 99 days."),
      ]),
      truncated: () => false,
    },
    { replaces: original.id },
  );
  await expect
    .poll(
      async () =>
        (await env.ctx.knowledge.document(tenantId, updated.document.id))
          .status,
    )
    .toBe("indexed");
  expect(updated.document.version).toBe(3);
  expect((await env.ctx.knowledge.document(tenantId, original.id)).status).toBe(
    "superseded",
  );
  expect(
    (await env.ctx.knowledge.documents(tenantId, kbId, true)).filter(
      (d) => d.lineageId === original.lineageId,
    ),
  ).toHaveLength(3);
});
