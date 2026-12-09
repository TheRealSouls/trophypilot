import { prisma } from "./db";
import { getSetting, setSetting } from "./site-settings";

/**
 * Trophy lists nobody on the site uses are removed to keep the database small
 * (Supabase's free plan allows 500 MB, and trophies are the biggest table). The
 * game stays in the catalogue; its list loads again from PSN the next time
 * someone opens the game page.
 *
 * A list is kept if any of these use the game: a member's synced games,
 * wishlist, rating, banner, favourite platinum or "playing now", a guide, guide
 * request, session, forum thread or platinum post; or if any of its trophies has
 * a tip, a guide step, a vault entry, an online flag or a member's unlock. Lists
 * loaded in the last 30 days are kept too, so lists people do open aren't
 * deleted and reloaded over and over.
 */
const KEEP_RECENT_DAYS = 30;
/** Lists removed per run (each is about 30 trophies). */
const PER_RUN = 400;
/** Once a run finds nothing to remove, the next check waits a day. */
const LAST_KEY = "lists-pruned-at";
const DAY = 86_400_000;

export async function pruneUnusedLists() {
  const last = await getSetting(LAST_KEY);
  if (last && Date.now() - Date.parse(last) < DAY) return { skipped: "checked within the last day" };

  // A Date, not make_interval(days => n): Prisma sends numbers as bigint, which make_interval refuses.
  const keepSince = new Date(Date.now() - KEEP_RECENT_DAYS * DAY);
  const victims = await prisma.$queryRaw<{ id: string }[]>`
    SELECT g."id" FROM "Game" g
    WHERE EXISTS (SELECT 1 FROM "Trophy" t WHERE t."gameId" = g."id")
      AND (g."listTriedAt" IS NULL OR g."listTriedAt" < ${keepSince})
      AND NOT EXISTS (SELECT 1 FROM "UserGame" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "Guide" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "GuideRequest" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "Session" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "ForumThread" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "Post" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "WishlistGame" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (SELECT 1 FROM "GameRating" x WHERE x."gameId" = g."id")
      AND NOT EXISTS (
        SELECT 1 FROM "User" x WHERE x."bannerGameId" = g."id" OR x."favouritePlatinumGameId" = g."id" OR x."nowPlayingGameId" = g."id"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "Trophy" t WHERE t."gameId" = g."id" AND (
          EXISTS (SELECT 1 FROM "UserTrophy" x WHERE x."trophyId" = t."id")
          OR EXISTS (SELECT 1 FROM "Tip" x WHERE x."trophyId" = t."id")
          OR EXISTS (SELECT 1 FROM "GuideStep" x WHERE x."trophyId" = t."id")
          OR EXISTS (SELECT 1 FROM "VaultTrophy" x WHERE x."trophyId" = t."id")
          OR EXISTS (SELECT 1 FROM "OnlineFlag" x WHERE x."trophyId" = t."id")
        )
      )
    LIMIT ${PER_RUN}`;

  if (!victims.length) {
    await setSetting(LAST_KEY, new Date().toISOString());
    return { removedLists: 0, removedTrophies: 0, done: true };
  }
  const ids = victims.map((v) => v.id);
  const removed = await prisma.trophy.deleteMany({ where: { gameId: { in: ids } } });
  return { removedLists: ids.length, removedTrophies: removed.count, done: false };
}
