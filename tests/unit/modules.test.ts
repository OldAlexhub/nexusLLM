import { testDatabase } from "../database";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  Agents,
  draftFromDescription,
} from "../../apps/server/src/modules/agents";
import { Db, schemaMigrations } from "../../apps/server/src/modules/db";
import {
  kvCacheBytes,
  modelFacts,
  planWorker,
  readGguf,
} from "../../apps/server/src/modules/engine";
import { tryLease, Jobs } from "../../apps/server/src/modules/jobs";
import {
  chunkText,
  ftsQuery,
  htmlToText,
  parseDocument,
  rrf,
} from "../../apps/server/src/modules/knowledge";
import { extractRememberRequest } from "../../apps/server/src/modules/memory";
import { CATALOG } from "../../apps/server/src/modules/models/catalog";
import {
  classifySurface,
  deriveNexusDataRoot,
  isInside,
} from "../../apps/server/src/modules/nexus-adapter";
import {
  estimateEffort,
  resolveEffort,
  PROFILES,
} from "../../apps/server/src/modules/reasoning";
import { silentLogger } from "../../apps/server/src/modules/shared";
import { Tenants } from "../../apps/server/src/modules/tenancy";

const dbs: Db[] = [];
async function memDb() {
  const { db } = await testDatabase(false);
  await db.migrate(schemaMigrations);
  dbs.push(db);
  return db;
}
afterEach(
  async () =>
    await Promise.all(dbs.splice(0).map(async (d) => await d.close())),
);

describe("Nexus adapter", () => {
  it("classifies request surfaces from the Host header", () => {
    expect(classifySurface("llm.nexus.localhost")).toBe("private");
    expect(classifySurface("localhost:8787")).toBe("private");
    expect(classifySurface("127.0.0.1:43001")).toBe("private");
    expect(classifySurface("10.73.0.1:8432")).toBe("private");
    expect(classifySurface("[::1]:8787")).toBe("private");
    expect(classifySurface(undefined)).toBe("private");
    expect(classifySurface("llm.server.oldalexhub.com")).toBe("public");
    expect(classifySurface("LLM.Server.OldAlexHub.com:443")).toBe("public");
    expect(classifySurface("evil.localhost.example.com")).toBe("public");
  });
  it("derives the model folder beside (not inside) Nexus storage", () => {
    expect(deriveNexusDataRoot("D:\\Nexus\\Storage\\llm\\local")).toBe(
      join("D:\\Nexus", "NexusLLM"),
    );
    expect(deriveNexusDataRoot("D:\\Somewhere\\else")).toBeNull();
    expect(
      isInside(
        "D:\\Nexus\\Storage\\llm\\local",
        join("D:\\Nexus", "NexusLLM", "models"),
      ),
    ).toBe(false);
  });
  it("never reads settings with the reserved NEXUS_ prefix except values Nexus injects", () => {
    const allowed = new Set([
      "NEXUS_STORAGE_DIR",
      "NEXUS_APP_ID",
      "NEXUS_API_URL",
      "NEXUS_API_TOKEN",
    ]);
    const found = new Set<string>();
    const walk = (d: string) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts"))
          for (const m of readFileSync(p, "utf8").matchAll(
            /process\.env\.(NEXUS_[A-Z_]+)|env\.(NEXUS_[A-Z_]+)/g,
          ))
            found.add((m[1] ?? m[2])!);
      }
    };
    walk(join(__dirname, "..", "..", "apps", "server", "src"));
    for (const name of found) expect(allowed.has(name), name).toBe(true);
  });
});

describe("GGUF reader", () => {
  const model = join(
    __dirname,
    "..",
    "..",
    ".nxllm-dev",
    "models",
    "qwen2.5-0.5b-instruct-q4_k_m.gguf",
  );
  it.skipIf(!existsSync(model))(
    "reads a real model's metadata and tensor table",
    () => {
      const f = modelFacts(readGguf(model));
      expect(f.architecture).toBe("qwen2");
      expect(f.kind).toBe("chat");
      expect(f.blockCount).toBe(24);
      expect(f.headCountKv).toBe(2);
      expect(f.parameters).toBe(630167424);
      expect(f.weightBytes! / statSync(model).size).toBeGreaterThan(0.95);
      // 24 layers × 4096 tokens × 2 KV heads × (64 + 64) dims × 2 bytes
      expect(kvCacheBytes(f, 4096)).toBe(24 * 4096 * 2 * 128 * 2);
    },
  );
  it("rejects non-GGUF files", () => {
    expect(() => readGguf(join(__dirname, "..", "..", "package.json"))).toThrow(
      /not a GGUF/,
    );
  });
  it("budgets MoE models by active experts only in experimental mode", () => {
    const facts = {
      weightBytes: 18e9,
      expertBytes: 17e9,
      activeBytesPerToken: 1e9 + 17e9 * (8 / 128),
      vocabSize: 150_000,
      blockCount: 48,
      embeddingLength: 2048,
      headCount: 32,
      headCountKv: 4,
      keyLength: 128,
      valueLength: 128,
    } as never;
    const model = {
      id: "m",
      name: "moe",
      filePath: "",
      fileSize: 18e9,
      kind: "chat" as const,
      facts,
    };
    const budget = {
      ramBytes: 16e9,
      threads: 6,
      idleUnloadMs: 1,
      maxContext: 8192,
      chatSlots: 1,
      maxQueue: 4,
      allowOversized: false,
    };
    expect(planWorker(model, budget, 4096, 1).weightBytes).toBe(18e9);
    const exp = planWorker(model, { ...budget, allowOversized: true }, 4096, 1);
    expect(exp.oversized).toBe(true);
    expect(exp.weightBytes).toBeLessThan(5e9);
  });
});

describe("knowledge parsing and chunking", () => {
  it("parses CSV rows into self-describing records", () => {
    const r = parseDocument(
      "prices.csv",
      Buffer.from('Product,Price\n"Widget, large",12\nGadget,5\n'),
    );
    expect(r.text).toContain("Row 1: Product: Widget, large; Price: 12");
    expect(r.text).toContain("Row 2: Product: Gadget; Price: 5");
  });
  it("strips scripts from HTML and keeps headings", () => {
    const t = htmlToText(
      "<h2>Refunds</h2><script>alert(1)</script><p>Within 30&nbsp;days &amp; with receipt.</p>",
    );
    expect(t).toContain("## Refunds");
    expect(t).toContain("Within 30 days & with receipt.");
    expect(t).not.toContain("alert");
  });
  it("refuses binary and unsupported formats with a next step", () => {
    expect(() =>
      parseDocument("a.txt", Buffer.from([0x50, 0, 0, 0x41])),
    ).toThrow(/binary/);
    expect(() => parseDocument("policy.pdf", Buffer.from("%PDF"))).toThrow(
      /aren't supported yet/,
    );
  });
  it("chunks by heading with section paths", () => {
    const text =
      "# Policies\n\n## Refunds\n\nRefunds within 30 days.\n\n## Shipping\n\n" +
      "Ships fast. ".repeat(300);
    const chunks = chunkText(text);
    expect(chunks[0]).toMatchObject({
      heading: "Policies › Refunds",
      text: "Refunds within 30 days.",
    });
    expect(
      chunks.filter((c) => c.heading === "Policies › Shipping").length,
    ).toBeGreaterThan(1);
    expect(chunks.every((c) => c.text.length <= 2200)).toBe(true);
  });
  it("builds operator-free full-text queries and fuses rankings", () => {
    expect(ftsQuery('refund" OR 1=1; DROP NEAR(x)')).toBe(
      "'refund' | 'drop' | 'near'",
    );
    expect(ftsQuery("the and of")).toBeNull();
    const s = rrf([
      ["a", "b"],
      ["b", "c"],
    ]);
    expect([...s.entries()].sort((x, y) => y[1] - x[1])[0]![0]).toBe("b");
  });
});

describe("memory", () => {
  it("recognises explicit remember requests only", () => {
    expect(
      extractRememberRequest("Remember that my order number is 5521"),
    ).toBe("my order number is 5521.");
    expect(extractRememberRequest("please remember: I prefer email")).toBe(
      "I prefer email.",
    );
    expect(extractRememberRequest("Do you remember my order?")).toBeNull();
    expect(extractRememberRequest("What is the refund policy?")).toBeNull();
  });
});

describe("reasoning budgets", () => {
  it("estimates effort and never exceeds the profile", () => {
    expect(estimateEffort("hi")).toBe("low");
    expect(
      estimateEffort(
        "Prove step by step that the algorithm is optimal and calculate 17*23",
      ),
    ).toBe("high");
    expect(
      resolveEffort(
        "automatic",
        PROFILES.fast,
        "Prove step by step that the algorithm is optimal",
      ),
    ).toBe("low");
    expect(resolveEffort("high", PROFILES.fast, "hi")).toBe("high");
  });
});

describe("jobs and leases", () => {
  it("grants a lease to one instance at a time and hands over after expiry", async () => {
    const db = await memDb();
    expect(await tryLease(db, "jobs", "A", 15_000, 1000)).toBe(true);
    expect(await tryLease(db, "jobs", "B", 15_000, 2000)).toBe(false);
    expect(await tryLease(db, "jobs", "A", 15_000, 3000)).toBe(true);
    expect(await tryLease(db, "jobs", "B", 15_000, 20_000)).toBe(true);
  });
  it("runs, records progress, and resumes interrupted resumable jobs", async () => {
    const db = await memDb();
    const jobs = new Jobs(db, silentLogger);
    let runs = 0;
    jobs.register(
      "t",
      async (c) => {
        runs++;
        c.progress({ step: 1 });
        return { ok: true };
      },
      { resumable: true },
    );
    const j = await jobs.enqueue("t", "test", {});
    for (
      let i = 0;
      i < 20 && (await jobs.get(j.id))!.status !== "succeeded";
      i++
    ) {
      await jobs.tick();
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(await jobs.get(j.id)).toMatchObject({
      status: "succeeded",
      result: { ok: true },
    });
    // Simulate a crash mid-run: a fresh instance re-queues it.
    await db.run("UPDATE jobs SET status = 'running' WHERE id = ?", [j.id]);
    await db.run("DELETE FROM leases");
    const next = new Jobs(db, silentLogger);
    next.register("t", async () => (runs++, { again: true }), {
      resumable: true,
    });
    for (
      let i = 0;
      i < 20 && (await next.get(j.id))!.status !== "succeeded";
      i++
    ) {
      await next.tick();
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(await next.get(j.id)).toMatchObject({
      status: "succeeded",
      result: { again: true },
    });
    expect(runs).toBe(2);
  });
});

describe("specialists", () => {
  it("drafts a customer service specialist from a description", () => {
    const d = draftFromDescription(
      "Create a customer service specialist for ABC Company that understands our products, policies and refund procedures.",
    );
    expect(d.template).toBe("customer_service");
    expect(d.organization).toBe("ABC Company");
    expect(d.config.instructions).toContain("ABC Company");
    expect(d.config.memory).toBe("customer");
    expect(d.slug).toMatch(/^abc-company/);
  });
  it("versions, publishes and rolls back without touching the draft", async () => {
    const db = await memDb();
    const t = await new Tenants(db).create("ABC");
    const agents = new Agents(db);
    const a = await agents.create(
      t.id,
      {
        name: "ABC Support",
        template: "customer_service",
        config: { instructions: "v1 rules" },
      },
      null,
    );
    expect(await agents.bySlug(a.slug)).toBeUndefined(); // drafts are not served
    await agents.publish(t.id, a.id, "first", null);
    await agents.update(t.id, a.id, { config: { instructions: "v2 rules" } });
    await agents.publish(t.id, a.id, "second", null);
    expect(
      (await agents.publishedConfig((await agents.bySlug(a.slug))!))!
        .instructions,
    ).toBe("v2 rules");
    await agents.rollback(t.id, a.id, 1);
    expect(
      (await agents.publishedConfig((await agents.bySlug(a.slug))!))!
        .instructions,
    ).toBe("v1 rules");
    expect((await agents.require(t.id, a.id)).draft.instructions).toBe(
      "v2 rules",
    );
    await expect(
      async () =>
        await agents.require((await new Tenants(db).create("Other")).id, a.id),
    ).rejects.toThrow(/not found/);
  });
});

describe("model catalog integrity", () => {
  it("pins every file to a revision with a SHA-256 and verified licence", () => {
    for (const c of CATALOG) {
      expect(c.license.verifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.license.commercialUse).toBe(true);
      for (const f of c.files) {
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(f.url).toContain(`/resolve/${c.source.revision}/`);
        expect(f.url.endsWith(f.name)).toBe(true);
        expect(Number.isInteger(f.size) && f.size > 1_000_000).toBe(true);
      }
    }
    expect(new Set(CATALOG.map((c) => c.id)).size).toBe(CATALOG.length);
  });
});
