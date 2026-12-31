import { loadConfig } from "../apps/server/src/config.ts";
import {
  preview,
  restoreIsolated,
} from "../apps/server/src/modules/lifecycle/backup.ts";
const [action, id] = process.argv.slice(2);
if (!id || !["--preview", "--verify", "--retain-isolated"].includes(action))
  throw Error(
    "Use --preview, --verify or --retain-isolated followed by a backup ID.",
  );
const signal = AbortSignal.timeout(12 * 3600000);
const result =
  action === "--preview"
    ? await preview(id, signal)
    : await restoreIsolated(
        loadConfig(),
        id,
        signal,
        action === "--retain-isolated",
      );
console.log(JSON.stringify(result, null, 2));
