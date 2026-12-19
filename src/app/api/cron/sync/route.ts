import { after, NextResponse } from "next/server";
import { cronRefusal } from "@/lib/cron-auth";
import { runAutoSync } from "@/lib/psn/auto-sync";

/**
 * Background sync on demand: re-syncs linked PSN accounts whose plan says they're due (Free every 7 days,
 * Premium every hour; see src/lib/plans.ts), plus libraries still part-way through their first import.
 * The server already does this itself every 15 minutes (src/lib/psn/auto-sync.ts), so calling this is optional.
 *
 * Call with `Authorization: Bearer $CRON_SECRET`. It answers straight away and syncs after the response.
 */
export const maxDuration = 300;

export async function GET(req: Request) {
  const refused = cronRefusal(req);
  if (refused) return refused;
  after(() => runAutoSync().catch((err) => console.error("[cron/sync] failed", err)));
  return NextResponse.json({ started: true });
}
