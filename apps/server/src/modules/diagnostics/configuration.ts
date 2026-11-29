import os from "node:os";
import { createHash } from "node:crypto";
import type { AppContext } from "../../context";
import type { ResourceSettings } from "../engine";
import { AppError, newId, nowIso } from "../shared";

// Shared by manual and guided resource edits, including the initial absent settings row.
export const RESOURCE_SETTINGS_LOCK = "nexus-llm:settings:resources";
type Rollback = {
  id: string;
  before: ResourceSettings;
  afterHash: string;
  appliedAt: string;
};
function hash(settings: ResourceSettings) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        Object.entries(settings).sort(([a], [b]) => a.localeCompare(b)),
      ),
    )
    .digest("hex");
}
export { hash as resourceSettingsHash };
const labels: Record<keyof ResourceSettings, string> = {
  ramBudgetMb: "Memory budget (MiB)",
  threads: "CPU threads",
  idleUnloadMinutes: "Idle unload (minutes)",
  maxContext: "Context tokens",
  chatSlots: "Concurrent chat slots",
  allowOversized: "Oversized model loading",
  accelerator: "Processor",
};
const changes = (before: ResourceSettings, after: ResourceSettings) =>
  (Object.keys(labels) as (keyof ResourceSettings)[])
    .filter((key) => before[key] !== after[key])
    .map((key) => ({
      key,
      label: labels[key],
      before: before[key],
      after: after[key],
    }));

/** Deterministic starter settings, not an AI-generated command or a measured optimum. */
export async function configurationPlan(ctx: AppContext) {
  const current = await ctx.engine.resourceSettings();
  const proposed: ResourceSettings = {
    ramBudgetMb: null,
    threads: Math.max(
      1,
      Math.min(
        4,
        Math.floor(os.availableParallelism() / 2),
        ctx.config.limits.maxThreads ?? 4,
      ),
    ),
    idleUnloadMinutes: 5,
    maxContext: 4096,
    chatSlots: 1,
    allowOversized: false,
    accelerator: "cpu",
  };
  const previous = await ctx.settings.get<Rollback | null>(
    "resources.assistantRollback",
    null,
  );
  return {
    revision: createHash("sha256")
      .update(hash(current) + hash(proposed))
      .digest("hex"),
    current,
    proposed,
    changes: changes(current, proposed),
    explanation: [
      "A conservative starting configuration for a shared CPU server; inference quality and speed still need evaluation.",
      ctx.config.limits.ramBudgetMb
        ? "Memory follows the Nexus environment limit and measured available RAM; the ordinary worker reserve remains active."
        : "Memory adjusts to available RAM, capped at half of physical RAM; the ordinary worker reserve remains active.",
      "Existing workers and requests are not restarted. New worker allocations use the updated limits.",
    ],
    undo:
      previous && previous.afterHash === hash(current)
        ? {
            id: previous.id,
            appliedAt: previous.appliedAt,
            changes: changes(current, previous.before),
          }
        : null,
  };
}

/** Caller holds the resource settings transaction lock and records an audit event in that transaction. */
export async function applyConfiguration(
  ctx: AppContext,
  input: { action: "apply" | "undo"; revision: string; undoId?: string },
) {
  const plan = await configurationPlan(ctx);
  if (input.revision !== plan.revision)
    throw AppError.conflict(
      "Resource settings changed. Refresh the preview and review the new values before applying.",
    );
  if (input.action === "apply") {
    if (!plan.changes.length)
      throw AppError.conflict(
        "These recommended settings are already configured.",
      );
    await ctx.settings.set("resources", plan.proposed);
    await ctx.settings.set("resources.assistantRollback", {
      id: newId("configuration"),
      before: plan.current,
      afterHash: hash(plan.proposed),
      appliedAt: nowIso(),
    } satisfies Rollback);
    return { action: input.action, changes: plan.changes };
  }
  const previous = await ctx.settings.get<Rollback | null>(
    "resources.assistantRollback",
    null,
  );
  if (!previous || !plan.undo || previous.id !== input.undoId)
    throw AppError.conflict(
      "These settings cannot be restored because a newer configuration was applied. Refresh the preview.",
    );
  await ctx.settings.set("resources", previous.before);
  await ctx.settings.set("resources.assistantRollback", null);
  return { action: input.action, changes: plan.undo.changes };
}
