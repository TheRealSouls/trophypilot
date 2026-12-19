import { accountsDueForSync, isDemoMode, syncUser } from "./sync";

// Sequential and capped per account (PSN_SYNC_TITLES_PER_RUN) to stay under PSN's rate limits.
const BATCH = Math.max(1, Number(process.env.PSN_SYNC_PER_RUN) || 10);
/** How often the server looks for members due a sync (each member is synced weekly; see src/lib/plans.ts). */
export const AUTO_SYNC_EVERY_MS = 15 * 60_000;

let running = false;

/**
 * Syncs the linked accounts that are due (Free weekly), one at a time. The server runs this itself every
 * 15 minutes (src/instrumentation-node.ts), so members stay up to date without an outside scheduler;
 * /api/cron/sync runs it on demand. One run at a time, whoever starts it.
 */
export async function runAutoSync() {
  if (running || isDemoMode()) return [];
  running = true;
  try {
    const due = await accountsDueForSync(BATCH);
    for (const a of due) {
      try {
        const job = await syncUser(a.userId, { trigger: "AUTO" });
        console.log(`[auto-sync] ${a.onlineId}: ${job.gamesSynced} lists, +${job.trophiesSynced} trophies, ${job.remaining} left`);
      } catch (e) {
        console.error(`[auto-sync] ${a.onlineId}:`, e instanceof Error ? e.message : e);
      }
    }
    return due.map((a) => a.onlineId);
  } finally {
    running = false;
  }
}
