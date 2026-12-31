import { setTimeout as sleep } from "node:timers/promises";
import os from "node:os";
import { z } from "zod";
import { AppError, newId, nowIso } from "../shared";
import type { JobContext } from "../jobs";
import { hardwareSnapshot } from "../engine";
import { digest, parsePack, suite, type Item } from "./definition";
import { catalog, examples, library, libraryHash } from "./library";
import { freeze, measure } from "./measure";
import { verify } from "./verify";
import {
  protocol,
  select,
  type Services,
  type Target,
  type Protocol,
  type Measurement,
} from "./protocol";
import { summarize, latest } from "./statistics";

type Run = {
  id: string;
  job_id: string;
  targets: string;
  status: string;
  error: string | null;
  lab_config: string;
  lab_summary: string | null;
  created_at: string;
  updated_at: string;
  suite_id: string;
};
type Pack = {
  id: string;
  lab_pack: string;
  name: string;
  revision: number;
  cases: string;
  sha256: string;
  created_at: string;
};
type Review = {
  reviewer: string;
  score: number;
  note: string;
  created_at: string;
  target_index: number;
  case_index: number;
  trial: number;
  attempt: number;
};
const encode = JSON.stringify;
const key = (m: Pick<Measurement, "target" | "index" | "trial">) =>
  [m.target, m.index, m.trial].join("/");
export const packSchema = z.object({
  name: z.string().trim().min(1).max(100),
  text: z.string().max(10000000),
  format: z.enum(["json", "jsonl"]),
  previous: z.string().optional(),
});
export const reviewSchema = z.object({
  target: z.number().int(),
  index: z.number().int(),
  trial: z.number().int(),
  attempt: z.number().int(),
  score: z.number().min(0).max(1),
  note: z.string().trim().min(1).max(2000),
});
export const actions = z.enum(["pause", "resume", "cancel", "retry"]);
const out = (r: Run) => ({
  ...r,
  targets: JSON.parse(r.targets) as Target[],
  lab_config: JSON.parse(r.lab_config) as Protocol & { size: number },
  lab_summary: r.lab_summary ? JSON.parse(r.lab_summary) : null,
});
export class Laboratory {
  constructor(private ctx: Services) {
    ctx.jobs.register("evaluation.lab", (c) => this.execute(c), {
      concurrency: 1,
      resumable: true,
    });
  }
  private async auth(t: string, u: string) {
    await this.ctx.automation.authorize(t, u, "training.manage");
  }
  private async lock(t: string, u: string) {
    await this.ctx.db.get(
      "SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
      ["evaluation:" + t + ":" + u],
    );
  }
  private async pack(t: string, u: string, id: string) {
    const row = await this.ctx.db.get<Pack>(
      "SELECT * FROM evaluation_suites WHERE tenant_id=? AND created_by=? AND id=? AND revision IS NOT NULL",
      [t, u, id],
    );
    if (!row) throw AppError.notFound("Pack");
    return row;
  }
  async exportPack(t: string, u: string, id: string) {
    await this.auth(t, u);
    return id === "core"
      ? library
      : id === "examples"
        ? examples
        : id.startsWith("domain-")
          ? examples.filter((x) => x.id === id)
          : suite.parse(JSON.parse((await this.pack(t, u, id)).cases));
  }
  async savePack(t: string, u: string, body: z.infer<typeof packSchema>) {
    await this.auth(t, u);
    const cases = parsePack(body.text, body.format);
    const deadline = AbortSignal.timeout(60000);
    for (const test of cases) {
      if (
        test.method !== "program" ||
        catalog.some((c) => c.id === test.id && digest(c) === digest(test))
      )
        continue;
      const result = await verify(test, test.expected, deadline);
      if (result.score !== 1)
        throw AppError.invalid(
          "Reference program does not pass its own tests for " + test.id,
        );
    }
    return this.ctx.db.transaction(async () => {
      await this.lock(t, u);
      const old = body.previous ? await this.pack(t, u, body.previous) : null;
      const id = newId("suite"),
        pack = old?.lab_pack ?? newId("pack"),
        revision = (old?.revision ?? 0) + 1;
      if (old) {
        const last = await this.ctx.db.get<Pack>(
          "SELECT id FROM evaluation_suites WHERE lab_pack=? AND tenant_id=? AND created_by=? ORDER BY revision DESC LIMIT 1",
          [pack, t, u],
        );
        if (last?.id !== old.id)
          throw AppError.conflict("Refresh before editing a newer revision.");
        const prev = suite.parse(JSON.parse(old.cases));
        const next = new Map(cases.map((c) => [c.id, c]));
        for (const before of prev) {
          const c = next.get(before.id);
          if (!c)
            throw AppError.invalid("Archive cases instead of removing IDs.");
          if (before.partition === "protected" && c.partition !== "protected")
            throw AppError.invalid("Held-out cases cannot be reclassified.");
          c.version = before.version;
          if (digest(c) !== digest(before)) c.version++;
        }
      }
      for (const c of cases) {
        if (
          !old &&
          catalog.some((item) => item.id === c.id && digest(item) !== digest(c))
        )
          throw AppError.invalid(
            "Choose a new ID for a modified built-in case.",
          );
      }
      const text = encode(suite.parse(cases));
      await this.ctx.db.run(
        "INSERT INTO evaluation_suites (id,tenant_id,created_by,name,cases,sha256,created_at,lab_pack,revision) VALUES (?,?,?,?,?,?,?,?,?)",
        [id, t, u, body.name, text, digest(text), nowIso(), pack, revision],
      );
      return { id, revision };
    });
  }
  async inventory(t: string, u: string) {
    await this.auth(t, u);
    return {
      hash: libraryHash,
      packs: await this.ctx.db.all<Omit<Pack, "cases">>(
        "SELECT id,name,revision,lab_pack,sha256,created_at FROM evaluation_suites WHERE tenant_id=? AND created_by=? AND revision IS NOT NULL ORDER BY created_at DESC",
        [t, u],
      ),
      domains: examples.map((c) => ({ id: c.id, name: c.category })),
      hardware: hardwareSnapshot(),
      budget: await this.ctx.engine.budget(),
    };
  }
  async list(t: string, u: string) {
    await this.auth(t, u);
    await this.ctx.db.run(
      "UPDATE evaluation_runs r SET status=j.status,error=j.error,updated_at=? FROM jobs j WHERE r.job_id=j.id AND r.tenant_id=? AND r.created_by=? AND r.lab_config IS NOT NULL AND r.status IN ('queued','running') AND j.status IN ('failed','cancelled')",
      [nowIso(), t, u],
    );
    const rows = await this.ctx.db.all<Run>(
      "SELECT * FROM evaluation_runs WHERE lab_config IS NOT NULL AND tenant_id=? AND created_by=? ORDER BY created_at DESC",
      [t, u],
    );
    return rows.map(out);
  }
  private async row(t: string, u: string, id: string) {
    const row = await this.ctx.db.get<Run>(
      "SELECT * FROM evaluation_runs WHERE lab_config IS NOT NULL AND tenant_id=? AND created_by=? AND id=?",
      [t, u, id],
    );
    if (!row) throw AppError.notFound("Laboratory run");
    return out(row);
  }
  private async observations(id: string) {
    const records = await this.ctx.db.all<{ payload: string }>(
      "SELECT payload FROM evaluation_observations WHERE run_id=? ORDER BY target_index,case_index,trial,attempt",
      [id],
    );
    const reviews = await this.ctx.db.all<Review>(
      "SELECT * FROM evaluation_reviews WHERE run_id=? ORDER BY id",
      [id],
    );
    const map = new Map(
      reviews.map((r) => [
        [r.target_index, r.case_index, r.trial, r.attempt].join("/"),
        r,
      ]),
    );
    const results = records.map(({ payload }) => {
      const m = JSON.parse(payload) as Measurement;
      const review = map.get(key(m) + "/" + m.attempt);
      if (review) {
        m.score = review.score;
        m.reason = review.note;
        m.evidence.review = review;
        m.outcome =
          m.score === 1 ? "correct" : m.score === 0 ? "incorrect" : "partial";
      }
      return m;
    });
    return { results, reviews };
  }
  async detail(t: string, u: string, id: string) {
    await this.auth(t, u);
    const run = await this.row(t, u, id);
    const snap = await this.ctx.db.get<Pack>(
      "SELECT cases,sha256 FROM evaluation_suites WHERE id=? AND tenant_id=? AND created_by=? AND lab_pack='snapshot'",
      [run.suite_id, t, u],
    );
    if (!snap || digest(snap.cases) !== snap.sha256)
      throw AppError.conflict("Snapshot integrity check failed.");
    const observations = await this.observations(id);
    const job = await this.ctx.jobs.require(run.job_id, t);
    const retry = job.payload.retry as Record<string, number> | undefined;
    return {
      ...run,
      cases: suite.parse(JSON.parse(snap.cases)),
      hash: snap.sha256,
      ...observations,
      retryProgress: retry
        ? {
            total: Object.keys(retry).length,
            completed: observations.results.filter(
              (m) => retry[key(m)] === m.attempt,
            ).length,
          }
        : null,
    };
  }
  private async summarize(id: string, cases: Item[], targets: Target[]) {
    const { results } = await this.observations(id);
    const stats = targets.map((_, i) =>
      summarize(
        cases,
        results.filter((m) => m.target === i),
      ),
    );
    await this.ctx.db.run(
      "UPDATE evaluation_runs SET lab_summary=? WHERE id=?",
      [encode(stats), id],
    );
  }
  async review(
    t: string,
    u: string,
    id: string,
    r: z.infer<typeof reviewSchema>,
  ) {
    await this.ctx.db.transaction(async () => {
      await this.lock(t, u);
      const run = await this.detail(t, u, id);
      if (
        !run.results.some(
          (m) =>
            key(m) === key(r) &&
            m.attempt === r.attempt &&
            (m.outcome === "pending_review" || m.evidence.review),
        )
      )
        throw AppError.invalid("Only human rubric responses may be reviewed.");
      await this.ctx.db.run(
        "INSERT INTO evaluation_reviews (run_id,target_index,case_index,trial,attempt,reviewer,score,note,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        [
          id,
          r.target,
          r.index,
          r.trial,
          r.attempt,
          u,
          r.score,
          r.note,
          nowIso(),
        ],
      );
      await this.summarize(id, run.cases, run.targets);
    });
    return { ok: true };
  }
  private async queue(
    t: string,
    u: string,
    id: string,
    retry?: Record<string, number>,
  ) {
    const job = await this.ctx.jobs.enqueue(
      "evaluation.lab",
      "Intelligence laboratory",
      { runId: id, retry },
      { tenantId: t, createdBy: u },
    );
    await this.ctx.db.run(
      "UPDATE evaluation_runs SET status='queued',job_id=?,updated_at=?,error=NULL WHERE id=?",
      [job.id, nowIso(), id],
    );
  }
  private async available(t: string, u: string) {
    if (
      await this.ctx.db.get(
        "SELECT id FROM evaluation_runs WHERE tenant_id=? AND created_by=? AND status IN ('queued','running')",
        [t, u],
      )
    )
      throw AppError.conflict("Pause or finish the active evaluation first.");
  }
  async start(t: string, u: string, input: unknown) {
    await this.auth(t, u);
    const p = protocol.parse(input);
    const cases = select(
      p,
      p.profile === "custom" && p.pack
        ? await this.exportPack(t, u, p.pack)
        : library,
    );
    if (cases.length * p.trials * p.targets.length > 20000)
      throw AppError.invalid(
        "Limit a single run to 20,000 observations. Run additional targets separately.",
      );
    const targets: Target[] = [];
    for (const x of p.targets) targets.push(await freeze(this.ctx, t, u, x));
    const config = {
      ...p,
      size: cases.length,
      libraryHash,
      hardware: hardwareSnapshot(),
      software: {
        application: this.ctx.config.version,
        node: process.version,
        os: os.release(),
        engine: this.ctx.engine.runtime.describe(),
        protocol: 1,
      },
      budget: await this.ctx.engine.budget(),
    };
    return this.ctx.db.transaction(async () => {
      await this.lock(t, u);
      await this.available(t, u);
      const id = newId("lab"),
        sid = newId("snapshot"),
        at = nowIso(),
        text = encode(cases);
      await this.ctx.db.run(
        "INSERT INTO evaluation_suites(id,tenant_id,created_by,name,cases,sha256,created_at,lab_pack) VALUES(?,?,?,?,?,?,?,'snapshot')",
        [sid, t, u, p.profile, text, digest(text), at],
      );
      await this.ctx.db.run(
        "INSERT INTO evaluation_runs(id,tenant_id,created_by,suite_id,targets,lab_config,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
        [id, t, u, sid, encode(targets), encode(config), at, at],
      );
      await this.queue(t, u, id);
      return { id };
    });
  }

  async change(
    t: string,
    u: string,
    id: string,
    action: z.infer<typeof actions>,
  ) {
    await this.auth(t, u);
    const cancel = await this.ctx.db.transaction(async () => {
      await this.lock(t, u);
      await this.ctx.db.get(
        "SELECT id FROM evaluation_runs WHERE tenant_id=? AND created_by=? AND id=? FOR UPDATE",
        [t, u, id],
      );
      const r = await this.row(t, u, id);
      if (action === "pause" || action === "cancel") {
        if (
          ![
            "queued",
            "running",
            ...(action === "cancel" ? ["paused"] : []),
          ].includes(r.status)
        )
          throw AppError.conflict("Evaluation has already stopped.");
        await this.ctx.db.run(
          "UPDATE evaluation_runs SET status=?,updated_at=? WHERE id=?",
          [action === "pause" ? "paused" : "cancelled", nowIso(), id],
        );
        return r.job_id;
      }
      await this.available(t, u);
      let retry: Record<string, number> | undefined;
      if (action === "retry" && ["succeeded", "failed"].includes(r.status)) {
        const failed = latest((await this.observations(id)).results).filter(
          (m) => m.outcome !== "pending_review" && m.score !== 1,
        );
        if (!failed.length) throw AppError.invalid("No failed cases to retry.");
        retry = Object.fromEntries(failed.map((m) => [key(m), m.attempt + 1]));
      } else if (
        action === "resume" &&
        ["paused", "failed"].includes(r.status)
      ) {
        retry = (await this.ctx.jobs.require(r.job_id, t)).payload
          .retry as typeof retry;
      } else throw AppError.conflict("Invalid evaluation transition.");
      await this.queue(t, u, id, retry);
    });
    if (cancel) await this.ctx.jobs.cancel(cancel, t);
    return { id };
  }
  private async execute(context: JobContext) {
    const { job, signal } = context,
      t = job.tenantId!,
      u = job.createdBy!,
      id = String(job.payload.runId);
    const retry = job.payload.retry as Record<string, number> | undefined;
    const guard =
      " WHERE id=? AND job_id=? AND tenant_id=? AND created_by=? AND status IN ('queued','running') AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND status='running' AND run_owner=? AND cancel_requested=0)";
    const args = [id, job.id, t, u, job.id, this.ctx.jobs.instanceId];
    const status = async (state: string, error: string | null = null) =>
      (
        await this.ctx.db.run(
          "UPDATE evaluation_runs SET status=?,error=?,updated_at=?" + guard,
          [state, error, nowIso(), ...args],
        )
      ).changes;
    if (!(await status("running"))) return { skipped: true };
    try {
      const run = await this.detail(t, u, id),
        p = run.lab_config;
      const seen = new Set(run.results.map((m) => key(m) + "/" + m.attempt));
      const todo = run.targets.map((_, target) =>
        run.cases.flatMap((c, index) =>
          Array.from({ length: p.trials }, (_, trial) => {
            const k = key({ target, index, trial });
            const attempt = retry ? retry[k] : 1;
            if (!attempt || seen.has(k + "/" + attempt)) return [];
            return [{ target, index, trial, attempt }];
          }).flat(),
        ),
      );
      const total = retry
        ? Object.keys(retry).length
        : p.size * p.trials * run.targets.length;
      let completed = total - todo.flat().length;
      const stop = new AbortController(),
        parent = AbortSignal.any([signal, stop.signal]);
      for (const [i, tasks] of todo.entries()) {
        let next = 0;
        const work = async () => {
          while (next < tasks.length) {
            const position = tasks[next++]!;
            while (
              p.interactivePriority &&
              this.ctx.engine.pool
                .status()
                .some((w) => w.queued > 0 || w.inflight >= w.slots)
            )
              await sleep(150, undefined, { signal: parent });
            parent.throwIfAborted();
            await this.auth(t, u);
            context.progress({
              phase: run.targets[i]!.label,
              completed,
              total,
            });
            const m = await measure(
              this.ctx,
              t,
              u,
              p,
              run.targets[i]!,
              run.cases[position.index]!,
              position,
              parent,
            );
            parent.throwIfAborted();
            await this.ctx.db.transaction(async () => {
              if (
                !(await this.ctx.db.get(
                  "SELECT id FROM evaluation_runs" + guard + " FOR UPDATE",
                  args,
                ))
              )
                throw AppError.conflict("Run is no longer active");
              await this.ctx.db.run(
                "INSERT INTO evaluation_observations(run_id,target_index,case_index,trial,attempt,payload,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                [id, i, m.index, m.trial, m.attempt, encode(m), nowIso()],
              );
            });
            context.progress({
              phase: run.targets[i]!.label,
              completed: ++completed,
              total,
            });
          }
        };
        const workers = Array.from(
          { length: Math.min(p.concurrency, tasks.length) },
          () => work(),
        );
        try {
          await Promise.all(workers);
        } catch (e) {
          stop.abort();
          await Promise.allSettled(workers);
          throw e;
        }
      }
      await this.ctx.db.transaction(async () => {
        await this.lock(t, u);
        if (!(await status("succeeded"))) return;
        await this.summarize(id, run.cases, run.targets);
      });
      return { completed, total };
    } catch (e) {
      if (!signal.aborted)
        await status(
          "failed",
          e instanceof Error ? e.message.slice(0, 200) : "Execution failed",
        );
      throw e;
    }
  }
}
