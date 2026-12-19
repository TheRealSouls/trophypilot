import { prisma } from "./db";
import { cached } from "./cache";
import { getSetting } from "./site-settings";
import { pointsFor } from "./trophies";

/**
 * Games the owner marked as shovelware (quick, low-effort platinums the community dislikes), for the
 * leaderboards that leave them out. Stored as one SiteSetting (a JSON list of game families: the
 * titleKey, or the game id for a list without one), so marking a game covers all its PS4, PS5 and
 * regional lists, including stacks that appear later.
 */
export const SHOVELWARE_KEY = "shovelware";
export const SHOVELWARE_TAG = "shovelware";

export const familyKey = (g: { id: string; titleKey: string | null }) => g.titleKey || g.id;

export function shovelwareFamilies(): Promise<string[]> {
  return cached(
    "shovelware:families",
    async () => {
      try {
        const v = JSON.parse((await getSetting(SHOVELWARE_KEY)) ?? "[]");
        return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
      } catch {
        return [];
      }
    },
    { ttlMs: 10 * 60_000, tags: [SHOVELWARE_TAG] },
  );
}

/** Every trophy list in a marked family, with its total trophy points (from PSN's counts). */
export function shovelwareLists(): Promise<{ id: string; points: number }[]> {
  return cached(
    "shovelware:lists",
    async () => {
      const keys = await shovelwareFamilies();
      if (!keys.length) return [];
      const games = await prisma.game.findMany({
        where: { OR: [{ titleKey: { in: keys } }, { id: { in: keys } }] },
        select: { id: true, definedCounts: true },
      });
      return games.map((g) => {
        const [platinum = 0, gold = 0, silver = 0, bronze = 0] = (g.definedCounts ?? "").split(",").map((n) => Number(n) || 0);
        return { id: g.id, points: pointsFor({ platinum, gold, silver, bronze }) };
      });
    },
    { ttlMs: 30 * 60_000, tags: [SHOVELWARE_TAG, "boards"] },
  );
}

export type ShovelwareTake = { points: number; platinums: number };

/**
 * What shovelware adds to each tracked player's totals, to take off on the boards without it.
 * Members who synced a list count exactly, from their own trophies. Other players are estimated
 * from their stored games (PSN's progress is weighted by points, so progress × the list's points),
 * which covers each player's newest 100 lists: where shovelware usually sits.
 */
export function shovelwareTakes(): Promise<Map<string, ShovelwareTake>> {
  return cached(
    "shovelware:takes",
    async () => {
      const lists = await shovelwareLists();
      const out = new Map<string, ShovelwareTake>();
      if (!lists.length) return out;
      const pointsOf = new Map(lists.map((l) => [l.id, l.points]));
      const ids = lists.map((l) => l.id);
      const [titles, synced] = await Promise.all([
        prisma.psnPlayerTitle.findMany({ where: { gameId: { in: ids } }, select: { accountId: true, gameId: true, progress: true, hasPlatinum: true } }),
        prisma.userGame.findMany({
          where: { gameId: { in: ids }, user: { psn: { verified: true, accountId: { not: null } } } },
          select: {
            gameId: true,
            hasPlatinum: true,
            earnedGold: true,
            earnedSilver: true,
            earnedBronze: true,
            voidedAt: true,
            user: { select: { psn: { select: { accountId: true } } } },
          },
        }),
      ]);
      // One entry per player and list: the estimate first, replaced by the exact count where a member synced it.
      const perList = new Map<string, ShovelwareTake & { accountId: string }>();
      for (const t of titles) {
        perList.set(`${t.accountId}|${t.gameId}`, {
          accountId: t.accountId,
          points: Math.round(((pointsOf.get(t.gameId) ?? 0) * t.progress) / 100),
          platinums: t.hasPlatinum ? 1 : 0,
        });
      }
      for (const u of synced) {
        const accountId = u.user.psn?.accountId;
        if (!accountId) continue;
        // A voided list is already off their totals.
        perList.set(
          `${accountId}|${u.gameId}`,
          u.voidedAt
            ? { accountId, points: 0, platinums: 0 }
            : {
                accountId,
                points: pointsFor({ platinum: u.hasPlatinum ? 1 : 0, gold: u.earnedGold, silver: u.earnedSilver, bronze: u.earnedBronze }),
                platinums: u.hasPlatinum ? 1 : 0,
              },
        );
      }
      for (const e of perList.values()) {
        const t = out.get(e.accountId) ?? { points: 0, platinums: 0 };
        t.points += e.points;
        t.platinums += e.platinums;
        out.set(e.accountId, t);
      }
      return out;
    },
    { ttlMs: 30 * 60_000, tags: [SHOVELWARE_TAG, "boards"] },
  );
}
