import { prisma } from "./db";
import { getSetting, setSetting } from "./site-settings";

/**
 * Keeps the points history (PsnPlayerSnapshot) small as more players are tracked.
 *
 * The weekly and monthly boards read a player's points as they stood when the
 * week or month began (the last snapshot at or before midnight UTC). So only
 * the last snapshot of each day matters, and once a day is older than any month
 * start a board can ask about, only the last of each week:
 *
 * 1. Last 40 days: the last snapshot per player per UTC day is kept.
 *    Older: the last per player per week (weeks start Monday, like the boards).
 * 2. A snapshot with the same points as the one before it is removed: the one
 *    before already says the same thing.
 *
 * Runs at most once a day. The first run goes through the whole table; later
 * runs only look at the last few weeks, since older rows were thinned already.
 */
const DAILY_FOR_DAYS = 40;
/** Later runs look back this far (whole weeks), enough to catch days crossing the 40-day line. */
const LOOK_BACK_DAYS = DAILY_FOR_DAYS + 14;
const LAST_KEY = "snapshots-thinned-at";
const DAY = 86_400_000;

export async function thinSnapshots() {
  const last = await getSetting(LAST_KEY);
  if (last && Date.now() - Date.parse(last) < DAY) return { skipped: "thinned within the last day" };

  const dailySince = new Date(Date.now() - DAILY_FOR_DAYS * DAY);
  // Start of the week LOOK_BACK_DAYS ago, so a week is never split between runs. The first run reads everything.
  const from = last ? new Date(Date.now() - LOOK_BACK_DAYS * DAY) : new Date(0);

  const buckets = await prisma.$executeRaw`
    DELETE FROM "PsnPlayerSnapshot" WHERE "id" IN (
      SELECT "id" FROM (
        SELECT "id", "accountId", "takenAt", ROW_NUMBER() OVER (
          PARTITION BY "accountId",
            CASE WHEN "takenAt" >= ${dailySince} THEN date_trunc('day', "takenAt") ELSE date_trunc('week', "takenAt") END
          ORDER BY "takenAt" DESC
        ) AS rn
        FROM "PsnPlayerSnapshot"
        WHERE "takenAt" >= date_trunc('week', ${from}::timestamp)
      ) s WHERE rn > 1
      -- A player's first snapshot stays: boards count gains from it for players first seen mid-week.
      AND EXISTS (
        SELECT 1 FROM "PsnPlayerSnapshot" e
        WHERE e."accountId" = s."accountId" AND e."takenAt" < s."takenAt"
      )
    )`;

  // Separate step, after the one above: removing a row equal to the one before it never changes what a board reads.
  const repeats = await prisma.$executeRaw`
    DELETE FROM "PsnPlayerSnapshot" WHERE "id" IN (
      SELECT "id" FROM (
        SELECT "id", "points", LAG("points") OVER (PARTITION BY "accountId" ORDER BY "takenAt") AS prev
        FROM "PsnPlayerSnapshot"
        WHERE "takenAt" >= date_trunc('week', ${from}::timestamp)
      ) s WHERE prev IS NOT NULL AND prev = "points"
    )`;

  await setSetting(LAST_KEY, new Date().toISOString());
  return { removedSameBucket: buckets, removedRepeats: repeats, fullPass: !last };
}
