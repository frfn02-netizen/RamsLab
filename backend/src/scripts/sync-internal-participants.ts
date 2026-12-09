import "dotenv/config";

import { connectDatabase } from "../config/database.js";
import {
  closeSyncDatabase,
  formatSyncSummary,
  runInternalParticipantSync,
} from "./internal-participant-sync.js";

async function main() {
  await connectDatabase();
  try {
    const result = await runInternalParticipantSync();
    console.log("\nInternal participant name sync complete\n");
    console.log(formatSyncSummary(result.rows));
    console.log(
      `\nSummary: ${result.updated} updated, ${result.created} created, ${result.unchanged} unchanged.`,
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
