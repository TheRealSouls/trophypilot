import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { getSetting, setSetting } from "./site-settings";

/**
 * PSN doesn't say which trophies need online play, so we read the descriptions: "Win 10 online matches",
 * "Play 100 multiplayer games", "Reach rank 5 in Ranked Matches". Descriptions that also offer a way
 * without going online ("online or solo", "split screen", "vs bots") are left alone. Staff can still mark
 * or unmark any trophy by hand, and a game is marked "Online trophies" when any of its trophies is.
 * Only lists being stored for the first time are read, so a trophy staff unmarked stays unmarked.
 */
const ONLINE = String.raw`\m(online|multiplayer|ranked match(es)?|matchmaking|playstation network|psn)\M`;
const NOT_ONLY_ONLINE = String.raw`\m(offline|local|split.?screen|single.?player|solo|bots?|cpu|ai|robots?)\M|online or|or online`;

/** Marks online trophies, and their games, in one list (or every list when no id is given). */
export async function markOnlineTrophies(gameId?: string) {
  const one = gameId ? Prisma.sql`AND "gameId" = ${gameId}` : Prisma.empty;
  const trophies = await prisma.$executeRaw`
    UPDATE "Trophy" SET "online" = TRUE
    WHERE NOT "online" AND "description" ~* ${ONLINE} AND "description" !~* ${NOT_ONLY_ONLINE} ${one}`;
  const oneGame = gameId ? Prisma.sql`AND g."id" = ${gameId}` : Prisma.empty;
  const games = await prisma.$executeRaw`
    UPDATE "Game" g SET "hasOnlineTrophies" = TRUE
    WHERE NOT g."hasOnlineTrophies" ${oneGame} AND EXISTS (SELECT 1 FROM "Trophy" t WHERE t."gameId" = g."id" AND t."online")`;
  return { trophies, games };
}

const BACKFILL_KEY = "online-trophies-marked";

/** Reads every list already stored, once (the games cron calls this; later runs do nothing). */
export async function markOnlineTrophiesOnce() {
  if (await getSetting(BACKFILL_KEY)) return { skipped: "done before" };
  const result = await markOnlineTrophies();
  await setSetting(BACKFILL_KEY, new Date().toISOString());
  return result;
}
