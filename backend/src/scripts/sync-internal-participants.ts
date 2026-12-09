import "dotenv/config";

import { connectDatabase } from "../config/database.js";
import {
  closeSyncDatabase,
  formatSyncSummary,
  runInternalParticipantSync,
} from "./internal-participant-sync.js";

async function main() {
  const dryRun = process.argv
    .slice(2)
    .some((arg) => arg === "--dry-run" || arg === "--dry");

  await connectDatabase();
  try {
    const result = await runInternalParticipantSync({ dryRun });
    console.log(
      dryRun
        ? "\nInternal participant name sync DRY RUN (no database writes)\n"
        : "\nInternal participant name sync complete\n",
    );
    console.log(formatSyncSummary(result.rows));
    console.log(
      `\nSummary: ${result.updated} updated, ${result.created} created, ${result.unchanged} unchanged.${
        dryRun ? " No database writes were performed." : ""
      }`,
    );
  } finally {
    await closeSyncDatabase();
  }
}

main().catch((error) => {
  console.error(
    "Failed to sync internal participant names:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
