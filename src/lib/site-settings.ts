import { prisma } from "./db";
import { cached } from "./cache";
import { parseSeason, SEASON_KEY, SEASON_TAG } from "./seasons";

/** Site-wide text staff edit from the dashboard (SiteSetting rows). */
export const FORUM_RULES_KEY = "forum-rules";
/** The home page hero picture staff set for an occasion (an https image address); none shows the game covers. */
export const HOME_BACKGROUND_KEY = "home-background";
/** Rules shown beside the guide editor. */
export const GUIDE_RULES_KEY = "guide-rules";

export async function getSetting(key: string) {
  return (await prisma.siteSetting.findUnique({ where: { key } }))?.value ?? null;
}

export async function setSetting(key: string, value: string, updatedById?: string) {
  await prisma.siteSetting.upsert({ where: { key }, create: { key, value, updatedById }, update: { value, updatedById } });
}

/** The seasonal theme staff switched on, or null. Read on every /api/me, so kept in memory for a minute. */
export function getSeason() {
  return cached(SEASON_KEY, async () => parseSeason(await getSetting(SEASON_KEY)), { ttlMs: 60_000, tags: [SEASON_TAG] });
}
