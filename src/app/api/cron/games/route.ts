import { after, NextResponse } from "next/server";
import { cronRefusal } from "@/lib/cron-auth";
import { backfillSeries, enrichPending, igdbEnabled } from "@/lib/igdb";
import { bust } from "@/lib/cache";
import { refreshGamePopularity, warmGamesList } from "@/lib/games-list";
import { pruneUnusedLists } from "@/lib/prune-lists";
import { thinSnapshots } from "@/lib/thin-snapshots";
import { markOnlineTrophiesOnce } from "@/lib/online-trophies";
import { warmBoards } from "@/lib/leaderboard";

/**
 * Fills in release dates, descriptions, genres, screenshots and trailers from
 * IGDB for games that haven't been looked up yet, most played first. Game
 * pages also do this on their first visit; this catches the rest.
 *
 * Call with `Authorization: Bearer $CRON_SECRET`, e.g. every 30 minutes.
 * Each game costs one IGDB request (4 a second allowed). It also refreshes
 * the "Most played" counts and pre-loads the first games list pages.
 */
export const maxDuration = 300;

const PER_RUN = Math.max(1, Number(process.env.IGDB_GAMES_PER_RUN) || 100);

export async function GET(req: Request) {
  const refused = cronRefusal(req);
  if (refused) return refused;
  // Answered straight away and done after the response: a hundred IGDB look-ups take longer than
  // schedulers and Cloudflare wait, and cut-off runs never got to refreshing the lists.
  after(async () => {
    try {
      // "Most played" counts, then the common games list pages, so they're ready before anyone asks.
      const popularity = await refreshGamePopularity().catch((err) => ({ error: String(err) }));
      const igdb = igdbEnabled() ? await enrichPending(PER_RUN) : { skipped: "IGDB_CLIENT_ID and IGDB_CLIENT_SECRET are not set" };
      // Series for games matched before series existed (a request per 500 games; nothing once caught up).
      const series = igdbEnabled() ? await backfillSeries().catch((err) => ({ error: String(err) })) : null;
      // Trophy lists nobody on the site uses, a batch per run (see src/lib/prune-lists.ts).
      const pruned = await pruneUnusedLists().catch((err) => ({ error: String(err) }));
      // Points history: one per day for 40 days, one per week before that (see src/lib/thin-snapshots.ts).
      const snapshots = await thinSnapshots().catch((err) => ({ error: String(err) }));
      // Online trophies in lists stored before they were detected (the first run only).
      const online = await markOnlineTrophiesOnce().catch((err) => ({ error: String(err) }));
      bust("games", "series");
      await warmGamesList().catch((err) => console.error("[games] warm failed", err));
      await warmBoards().catch((err) => console.error("[games] boards warm failed", err));
      console.log("[cron/games]", JSON.stringify({ igdb, series, pruned, snapshots, online, popularityUpdated: popularity }).slice(0, 1000));
    } catch (err) {
      console.error("[cron/games] failed", err);
    }
  });
  return NextResponse.json({ started: true });
}
