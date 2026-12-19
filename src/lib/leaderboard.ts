import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { cached } from "./cache";
import { getFriendIds } from "./social";
import { startOfMonthUTC, startOfWeekUTC } from "./utils";
import { extendedLevel, levelFromPoints, ULTRA_RARE_MAX } from "./trophies";
import { ultraRaresByMember } from "./stats";
import { shovelwareTakes } from "./shovelware";

export const METRICS = {
  points: "Trophy points",
  platinums: "Platinums",
  golds: "Golds",
  silvers: "Silvers",
  bronzes: "Bronzes",
  completion: "Avg. completion",
  rare: "Ultra rares",
} as const;

/** The boards that rank one trophy grade, and the matching column. */
export const GRADE_METRICS = { golds: "gold", silvers: "silver", bronzes: "bronze" } as const;
export const PERIODS = { all: "All time", weekly: "This week", monthly: "This month" } as const;
export const SCOPES = { global: "Global", country: "Country", friends: "Friends", following: "Following" } as const;
/** Boards that depend on who is looking: worked out fresh, never shared. */
export const isPersonalScope = (scope: string) => scope === "friends" || scope === "following";

export type Metric = keyof typeof METRICS;
export type Period = keyof typeof PERIODS;
export type Scope = keyof typeof SCOPES;

export type LeaderboardRow = {
  /** TrophyPilot's level past PSN's 999 cap, when the board knows the player's total points. */
  extLevel?: number;
  rank: number;
  /** Stable React key: the user id for members, the PSN account id otherwise. */
  key: string;
  /** "member" rows link to /u/[username]; "psn" rows are tracked PSN players who haven't joined. */
  kind: "member" | "psn";
  href: string;
  name: string;
  userId: string | null;
  username: string | null;
  country: string | null;
  avatarHue: number;
  avatarUrl: string | null;
  /** The member's chosen picture (User.avatar), if any. */
  avatar: string | null;
  level: number;
  points: number;
  platinums: number;
  golds: number;
  silvers: number;
  bronzes: number;
  trophies: number;
  /** Members: from their synced trophies. Tracked players: counted list by list (see countUltraRares). */
  rare: number | null;
  /** True while some of a tracked player's lists are still to be counted, so `rare` is a running total. */
  rarePartial: boolean;
  completion: number | null;
  games: number | null;
};

type Opts = {
  metric: Metric;
  period: Period;
  scope: Scope;
  country?: string | null;
  viewerId?: string | null;
  limit?: number;
  /** Leave out the games the owner marked as shovelware (all-time points and platinums only, see cleanApplies). */
  clean?: boolean;
};

/** The shovelware-free boards: all-time points and platinums, global or by country. */
export function cleanApplies(opts: Pick<Opts, "metric" | "period" | "scope">) {
  return opts.period === "all" && (opts.metric === "points" || opts.metric === "platinums") && !isPersonalScope(opts.scope);
}

/** Minimum games before someone ranks on the completion board (stops 1-game 100%ers topping it). */
export const COMPLETION_MIN_GAMES = 5;

type MemberRaw = {
  userId: string;
  username: string;
  country: string | null;
  avatarHue: number;
  avatar: string | null;
  onlineId: string | null;
  avatarUrl: string | null;
  accountId: string | null;
  points: number;
  platinums: number;
  golds: number;
  silvers: number;
  bronzes: number;
  rare: number;
  trophies: number;
  completion: number;
  games: number;
};

/**
 * True when the board ranks Sony's real totals (all time) or gains between
 * snapshots (weekly/monthly) for every tracked player, rather than members'
 * synced trophy history.
 */
export function usesPsnTotals(opts: Pick<Opts, "metric" | "period" | "scope">) {
  if (isPersonalScope(opts.scope)) return false;
  // Ultra rares and completion are only known all time for players who haven't joined.
  return opts.metric === "points" || opts.metric === "platinums" || opts.period === "all";
}

/**
 * Global and country boards are the same for everyone, so they are cached
 * (served instantly, refreshed in the background): two minutes for this week
 * and month, 15 minutes all time, which only moves when someone syncs and
 * costs the most to work out. Friends boards depend on the viewer and are
 * always worked out fresh.
 */
export async function getLeaderboard(opts: Opts): Promise<LeaderboardRow[]> {
  if (isPersonalScope(opts.scope)) return buildLeaderboard(opts);
  const country = opts.scope === "country" ? (opts.country ?? "") : "";
  const clean = !!opts.clean && cleanApplies(opts);
  const key = `board:${opts.metric}:${opts.period}:${opts.scope}:${country}:${opts.limit ?? 100}${clean ? ":clean" : ""}`;
  const ttlMs = opts.period === "all" ? 30 * 60_000 : 5 * 60_000;
  return cached(key, () => buildLeaderboard({ ...opts, clean, viewerId: null }), { ttlMs, maxStaleMs: 6 * 60 * 60_000, tags: ["boards"] });
}

/** Pages of a board worked out from its cached top (the first CACHED_PAGES); deeper all-time pages read just their own rows. */
export const CACHED_PAGES = 20;

/**
 * One page of a board. The first pages come from the cached top of the board. Pages past that, on the
 * all-time boards ranked by PSN totals (thousands of tracked players), read only their own 50 rows,
 * ranked by their place in the table, so page 200 costs no more than page 2.
 */
export async function getLeaderboardPage(opts: Opts, page: number, perPage: number): Promise<{ rows: LeaderboardRow[]; more: boolean }> {
  const deep = page > CACHED_PAGES && opts.period === "all" && !isPersonalScope(opts.scope) && usesPsnTotals(opts) && !opts.clean;
  if (!deep) {
    // Page 1 alone, then pages 2 to CACHED_PAGES all from one cached top: one entry per page number
    // (up to 1,000 rows each) filled the server's memory.
    const limit = page === 1 ? perPage : CACHED_PAGES * perPage;
    const board = await getLeaderboard({ ...opts, limit });
    const more = page < CACHED_PAGES && (page === 1 ? board.length === perPage : board.length > page * perPage);
    return { rows: board.slice((page - 1) * perPage, page * perPage), more };
  }
  const metric: Metric = opts.metric;
  const rows = await psnTotalsBoard({ ...opts, metric, viewerId: null }, [], perPage, (page - 1) * perPage);
  return { rows, more: rows.length === perPage };
}

async function buildLeaderboard(opts: Opts): Promise<LeaderboardRow[]> {
  const { period, limit = 100 } = opts;
  // Completion is a lifetime stat with no meaningful weekly/monthly variant.
  const metric: Metric = opts.metric === "completion" && period !== "all" ? "points" : opts.metric;
  const members = await memberBoard({ ...opts, metric }, limit);

  if (!usesPsnTotals({ ...opts, metric })) return members.map((m, i) => memberRow(m, i + 1));
  return psnTotalsBoard({ ...opts, metric }, members, limit);
}

function memberRow(m: MemberRaw, rank: number): LeaderboardRow {
  return {
    rank,
    key: m.userId,
    kind: "member",
    href: `/u/${m.username}`,
    name: m.onlineId ?? m.username,
    userId: m.userId,
    username: m.username,
    country: m.country,
    avatarHue: m.avatarHue,
    avatarUrl: m.avatarUrl,
    avatar: m.avatar,
    level: levelFromPoints(m.points).level,
    points: m.points,
    platinums: m.platinums,
    golds: m.golds,
    silvers: m.silvers,
    bronzes: m.bronzes,
    trophies: m.trophies,
    rare: m.rare,
    rarePartial: false,
    completion: m.completion,
    games: m.games,
  };
}

/**
 * All-time global/country board built from PsnPlayer: the real PSN totals of
 * every player the site has seen, members or not. Members whose PSN summary
 * we have are ranked by it (a partial import won't hold them back); members
 * without one (demo mode, not synced yet) fall back to their synced trophies.
 */
async function psnTotalsBoard(opts: Opts, members: MemberRaw[], limit: number, offset = 0): Promise<LeaderboardRow[]> {
  const country = opts.scope === "country" ? opts.country : null;
  if (opts.scope === "country" && !country) return [];

  // Linked members who are private or opted out of leaderboards stay off, PSN summary included.
  const excluded = await prisma.psnAccount.findMany({
    where: {
      accountId: { not: null },
      user: { OR: [{ showOnLeaderboards: false }, { profileVisibility: { not: "PUBLIC" } }] },
    },
    select: { accountId: true },
  });
  const excludedIds = excluded.map((e) => e.accountId!);
  const orderBy: Prisma.PsnPlayerOrderByWithRelationInput[] = {
    points: [{ points: "desc" }, { platinum: "desc" }],
    platinums: [{ platinum: "desc" }, { points: "desc" }],
    golds: [{ gold: "desc" }, { points: "desc" }],
    silvers: [{ silver: "desc" }, { points: "desc" }],
    bronzes: [{ bronze: "desc" }, { points: "desc" }],
    rare: [{ ultraRare: { sort: "desc", nulls: "last" } }, { points: "desc" }],
    completion: [{ avgCompletion: { sort: "desc", nulls: "last" } }, { gamesPlayed: "desc" }],
  }[opts.metric] as Prisma.PsnPlayerOrderByWithRelationInput[];
  const where: Prisma.PsnPlayerWhereInput = {
    hidden: false,
    trophiesPrivate: false,
    accountId: { notIn: excludedIds },
    ...(country ? { country } : {}),
  };
  const players: PlayerTotals[] =
    opts.clean && cleanApplies(opts)
      ? await cleanPlayers(where, orderBy, opts.metric as "points" | "platinums", limit)
      : opts.period === "all"
      ? (
          await prisma.psnPlayer.findMany({
            where: {
              hidden: false,
              trophiesPrivate: false,
              accountId: { notIn: excludedIds },
              ...(country ? { country } : {}),
              ...(opts.metric === "rare" ? { ultraRare: { not: null } } : {}),
              ...(opts.metric === "completion" ? { gamesPlayed: { gte: COMPLETION_MIN_GAMES } } : {}),
            },
            orderBy,
            skip: offset,
            take: limit,
          })
        ).map((p) => ({ ...p, trophies: p.platinum + p.gold + p.silver + p.bronze }))
      : await playerGains(opts, country ?? null, excludedIds, limit);

  // Which of these players are members (public, on leaderboards)?
  const linked = await prisma.psnAccount.findMany({
    where: {
      verified: true,
      accountId: { in: players.map((p) => p.accountId) },
      user: { showOnLeaderboards: true, profileVisibility: "PUBLIC" },
    },
    select: { accountId: true, user: { select: { id: true, username: true, avatarHue: true, avatar: true } } },
  });
  const memberByAccount = new Map(linked.map((l) => [l.accountId!, l.user]));
  // Synced stats for exactly the members on this board, wherever they rank on the members-only board.
  const shownMembers = linked.map((l) => l.user.id);
  const memberStats = new Map(
    [...members, ...(shownMembers.length ? await memberBoard({ ...opts, scope: "global", ids: shownMembers }, shownMembers.length) : [])].map((m) => [
      m.userId,
      m,
    ]),
  );
  const allTime = opts.period === "all";
  // Members' PSN totals still include lists staff voided, so those come off here.
  const voided = allTime ? await voidedTotals() : new Map<string, VoidedTotals>();

  const rows: Omit<LeaderboardRow, "rank">[] = players.map((raw) => {
    const m = memberByAccount.get(raw.accountId);
    const v = m && voided.get(m.id);
    const p = v
      ? {
          ...raw,
          points: raw.points - v.points,
          platinum: raw.platinum - v.platinums,
          gold: (raw.gold ?? 0) - v.golds,
          silver: (raw.silver ?? 0) - v.silvers,
          bronze: (raw.bronze ?? 0) - v.bronzes,
          trophies: raw.trophies - v.trophies,
        }
      : raw;
    const stats = m ? memberStats.get(m.id) : undefined;
    return {
      key: m?.id ?? p.accountId,
      kind: m ? "member" : "psn",
      href: m ? `/u/${m.username}` : `/psn/${encodeURIComponent(p.onlineId)}`,
      name: p.onlineId,
      userId: m?.id ?? null,
      username: m?.username ?? null,
      country: p.country,
      avatarHue: m?.avatarHue ?? 0,
      avatarUrl: p.avatarUrl,
      avatar: m?.avatar ?? null,
      level: p.trophyLevel,
      extLevel: extendedLevel(p.trophyLevel, raw.totalPoints ?? (allTime ? raw.points : 0))?.level,
      points: p.points,
      platinums: p.platinum,
      golds: p.gold ?? stats?.golds ?? 0,
      silvers: p.silver ?? stats?.silvers ?? 0,
      bronzes: p.bronze ?? stats?.bronzes ?? 0,
      trophies: p.trophies,
      // Weekly and monthly boards measure gains; a tracked player's ultra rares and completion are all-time only.
      rare: stats?.rare ?? (allTime ? (p.ultraRare ?? null) : null),
      rarePartial: !stats && allTime && (p.ultraRarePending ?? 0) > 0,
      completion: stats?.completion ?? (allTime ? (p.avgCompletion ?? null) : null),
      games: stats?.games ?? (allTime ? (p.gamesPlayed ?? null) : null),
    };
  });

  // Members with no PSN summary yet compete with their synced totals.
  const known = new Set(
    (
      await prisma.psnPlayer.findMany({
        where: { accountId: { in: members.flatMap((m) => (m.accountId ? [m.accountId] : [])) } },
        select: { accountId: true },
      })
    ).map((p) => p.accountId),
  );
  // Ultra rare and completion boards also take members whose lists aren't counted on their PSN summary yet.
  const byStats = opts.metric === "rare" || opts.metric === "completion";
  const present = new Set(rows.map((r) => r.userId));
  for (const m of members) {
    if (present.has(m.userId)) continue;
    if (!m.accountId || !known.has(m.accountId) || byStats) rows.push(memberRow(m, 0));
  }

  const key = {
    points: (r: Omit<LeaderboardRow, "rank">) => [r.points, r.platinums],
    platinums: (r: Omit<LeaderboardRow, "rank">) => [r.platinums, r.points],
    golds: (r: Omit<LeaderboardRow, "rank">) => [r.golds, r.points],
    silvers: (r: Omit<LeaderboardRow, "rank">) => [r.silvers, r.points],
    bronzes: (r: Omit<LeaderboardRow, "rank">) => [r.bronzes, r.points],
    rare: (r: Omit<LeaderboardRow, "rank">) => [r.rare ?? -1, r.points],
    completion: (r: Omit<LeaderboardRow, "rank">) => [r.completion ?? -1, r.games ?? 0],
  }[opts.metric];
  if (opts.metric === "completion") {
    // Same minimum as the members' board, for members ranked on their synced games.
    for (let i = rows.length - 1; i >= 0; i--) if ((rows[i].games ?? 0) < COMPLETION_MIN_GAMES) rows.splice(i, 1);
  }
  rows.sort((a, b) => {
    const [a1, a2] = key(a);
    const [b1, b2] = key(b);
    return b1 - a1 || b2 - a2;
  });
  return rows.slice(0, limit).map((r, i) => ({ ...r, rank: offset + i + 1 }));
}

type VoidedTotals = { points: number; platinums: number; golds: number; silvers: number; bronzes: number; trophies: number };

/** What each member's voided lists add up to, to take off their PSN totals. Few rows; cached with the boards. */
const voidedTotals = () =>
  cached(
    "voided-totals",
    async () => {
      const rows = await prisma.userGame.findMany({
        where: { voidedAt: { not: null } },
        select: { userId: true, hasPlatinum: true, earnedGold: true, earnedSilver: true, earnedBronze: true, earnedCount: true },
      });
      const out = new Map<string, VoidedTotals>();
      for (const r of rows) {
        const t = out.get(r.userId) ?? { points: 0, platinums: 0, golds: 0, silvers: 0, bronzes: 0, trophies: 0 };
        t.points += (r.hasPlatinum ? 300 : 0) + r.earnedGold * 90 + r.earnedSilver * 30 + r.earnedBronze * 15;
        t.platinums += r.hasPlatinum ? 1 : 0;
        t.golds += r.earnedGold;
        t.silvers += r.earnedSilver;
        t.bronzes += r.earnedBronze;
        t.trophies += r.earnedCount;
        out.set(r.userId, t);
      }
      return out;
    },
    { ttlMs: 30 * 60_000, tags: ["boards"] },
  );

type PlayerTotals = {
  /** All-time points, on boards whose points are gains (weekly, monthly). */
  totalPoints?: number;
  accountId: string;
  onlineId: string;
  avatarUrl: string | null;
  country: string | null;
  trophyLevel: number;
  points: number;
  platinum: number;
  trophies: number;
  /** Known all time (Sony's totals); weekly and monthly gains don't track grades. */
  gold?: number;
  silver?: number;
  bronze?: number;
  ultraRare?: number | null;
  ultraRarePending?: number | null;
  avgCompletion?: number | null;
  gamesPlayed?: number | null;
};

/**
 * All-time totals with shovelware taken off (src/lib/shovelware.ts), best first. Taking it off only
 * lowers totals, so players are read in their usual order until nobody further down could still
 * pass the last one on the board.
 */
async function cleanPlayers(
  where: Prisma.PsnPlayerWhereInput,
  orderBy: Prisma.PsnPlayerOrderByWithRelationInput[],
  metric: "points" | "platinums",
  limit: number,
): Promise<PlayerTotals[]> {
  const takes = await shovelwareTakes();
  const main = (p: { points: number; platinum: number }) => (metric === "points" ? p.points : p.platinum);
  for (let take = limit + 200; ; take *= 2) {
    const raw = await prisma.psnPlayer.findMany({ where, orderBy, take });
    const adjusted = raw.map((p) => {
      const t = takes.get(p.accountId);
      return {
        ...p,
        totalPoints: p.points,
        points: p.points - (t?.points ?? 0),
        platinum: p.platinum - (t?.platinums ?? 0),
        trophies: p.platinum + p.gold + p.silver + p.bronze,
      };
    });
    adjusted.sort((a, b) =>
      metric === "points" ? b.points - a.points || b.platinum - a.platinum : b.platinum - a.platinum || b.points - a.points,
    );
    const last = adjusted[limit - 1];
    const lowestRead = raw[raw.length - 1];
    // Everyone left has at most lowestRead's total, so they can't pass the last one shown.
    if (raw.length < take || !last || !lowestRead || main(last) >= main(lowestRead) || take >= 50_000) return adjusted.slice(0, limit);
  }
}

/**
 * Points, platinums and trophies each tracked player gained since the start of
 * the week or month, measured between stored snapshots. The baseline is the
 * last snapshot before the period, or the first one we have if they were
 * first seen during it.
 */
async function playerGains(opts: Opts, country: string | null, excluded: string[], limit: number): Promise<PlayerTotals[]> {
  const since = opts.period === "weekly" ? startOfWeekUTC() : startOfMonthUTC();
  const baseline = (col: "points" | "platinum" | "trophies") => Prisma.sql`COALESCE(
      (SELECT s.${Prisma.raw(`"${col}"`)} FROM "PsnPlayerSnapshot" s WHERE s."accountId" = p."accountId" AND s."takenAt" <= ${since} ORDER BY s."takenAt" DESC LIMIT 1),
      (SELECT s.${Prisma.raw(`"${col}"`)} FROM "PsnPlayerSnapshot" s WHERE s."accountId" = p."accountId" ORDER BY s."takenAt" ASC LIMIT 1)
    )`;
  const filters = [Prisma.sql`p."hidden" = FALSE`, Prisma.sql`p."trophiesPrivate" = FALSE`];
  if (country) filters.push(Prisma.sql`p."country" = ${country}`);
  if (excluded.length) filters.push(Prisma.sql`p."accountId" NOT IN (${Prisma.join(excluded)})`);
  const order = opts.metric === "platinums" ? Prisma.sql`platinum DESC, points DESC` : Prisma.sql`points DESC, platinum DESC`;

  const rows = await prisma.$queryRaw<PlayerTotals[]>`
    SELECT * FROM (
      SELECT p."accountId", p."onlineId", p."avatarUrl", p."country", p."trophyLevel", p."points" AS "totalPoints",
        CAST(p."points" - ${baseline("points")} AS INTEGER) AS points,
        CAST(p."platinum" - ${baseline("platinum")} AS INTEGER) AS platinum,
        CAST((p."platinum" + p."gold" + p."silver" + p."bronze") - ${baseline("trophies")} AS INTEGER) AS trophies
      FROM "PsnPlayer" p
      WHERE ${Prisma.join(filters, " AND ")}
    ) AS gains WHERE points > 0
    ORDER BY ${order}
    LIMIT ${limit}
  `;
  return rows.map((r) => ({ ...r, points: Number(r.points), platinum: Number(r.platinum), trophies: Number(r.trophies) }));
}

const memberOrder: Record<Metric, Prisma.Sql> = {
  points: Prisma.sql`points DESC, platinums DESC`,
  platinums: Prisma.sql`platinums DESC, points DESC`,
  golds: Prisma.sql`golds DESC, points DESC`,
  silvers: Prisma.sql`silvers DESC, points DESC`,
  bronzes: Prisma.sql`bronzes DESC, points DESC`,
  rare: Prisma.sql`rare DESC, points DESC`,
  completion: Prisma.sql`completion DESC, games DESC`,
};

/**
 * All-time totals for members, from their per-game rows (UserGame: earned counts per grade,
 * platinum, progress) rather than adding up every trophy they've earned: a few thousand rows
 * instead of hundreds of thousands, with the same numbers. Ultra rares come from one pass over
 * the rare trophies only (Trophy.earnedRate is indexed).
 */
async function memberTotalsBoard(filters: Prisma.Sql[], metric: Metric, limit: number): Promise<MemberRaw[]> {
  // Lists staff voided (faked timestamps) don't count.
  const where = Prisma.sql`WHERE ${Prisma.join([Prisma.sql`ug."voidedAt" IS NULL`, ...filters], " AND ")}`;
  // Ultra rares come from the shared count, so that board sorts here, after the totals.
  const byRare = metric === "rare";
  const minGames = metric === "completion" ? Prisma.sql` AND COUNT(*) >= ${COMPLETION_MIN_GAMES}` : Prisma.empty;
  const rows = await prisma.$queryRaw<MemberRaw[]>`
    SELECT
      u."id" AS "userId", u."username", u."country", u."avatarHue", u."avatar",
      p."onlineId", p."avatarUrl", p."accountId",
      CAST(SUM((CASE WHEN ug."hasPlatinum" THEN 300 ELSE 0 END) + ug."earnedGold" * 90 + ug."earnedSilver" * 30 + ug."earnedBronze" * 15) AS INTEGER) AS points,
      CAST(SUM(CASE WHEN ug."hasPlatinum" THEN 1 ELSE 0 END) AS INTEGER) AS platinums,
      CAST(SUM(ug."earnedGold") AS INTEGER) AS golds,
      CAST(SUM(ug."earnedSilver") AS INTEGER) AS silvers,
      CAST(SUM(ug."earnedBronze") AS INTEGER) AS bronzes,
      CAST(SUM(ug."earnedCount") AS INTEGER) AS trophies,
      CAST(ROUND(AVG(ug."progress")) AS INTEGER) AS completion,
      CAST(COUNT(*) AS INTEGER) AS games
    FROM "UserGame" ug
    JOIN "User" u ON u."id" = ug."userId"
    LEFT JOIN "PsnAccount" p ON p."userId" = u."id"
    ${where}
    GROUP BY u."id", p."onlineId", p."avatarUrl", p."accountId"
    HAVING SUM(ug."earnedCount") > 0${minGames}
    ORDER BY ${byRare ? memberOrder.points : memberOrder[metric]}
    ${byRare ? Prisma.empty : Prisma.sql`LIMIT ${limit}`}
  `;
  const rares = await ultraRaresByMember();
  const out = rows.map((r) => ({
    ...r,
    points: Number(r.points),
    platinums: Number(r.platinums),
    golds: Number(r.golds),
    silvers: Number(r.silvers),
    bronzes: Number(r.bronzes),
    rare: rares.get(r.userId) ?? 0,
    trophies: Number(r.trophies),
    completion: Number(r.completion ?? 0),
    games: Number(r.games),
  }));
  return byRare ? out.sort((a, b) => b.rare - a.rare || b.points - a.points).slice(0, limit) : out;
}

async function memberBoard(opts: Opts & { metric: Metric; ids?: string[] }, limit: number): Promise<MemberRaw[]> {
  const { period, scope, metric } = opts;

  const filters: Prisma.Sql[] = [];

  if (opts.ids) {
    // Stats for particular members already cleared to appear on a board.
    filters.push(Prisma.sql`u."id" IN (${Prisma.join(opts.ids)})`);
  } else if (scope === "friends") {
    if (!opts.viewerId) return [];
    const ids = [opts.viewerId, ...(await getFriendIds(opts.viewerId))];
    // Friends can see friends-only profiles; the viewer always sees themselves.
    filters.push(
      Prisma.sql`u."id" IN (${Prisma.join(ids)})`,
      Prisma.sql`(u."id" = ${opts.viewerId} OR (u."showOnLeaderboards" = TRUE AND u."profileVisibility" <> 'PRIVATE'))`,
    );
  } else if (scope === "following") {
    if (!opts.viewerId) return [];
    const [follows, friends] = await Promise.all([
      prisma.follow.findMany({ where: { followerId: opts.viewerId }, select: { followingId: true } }),
      getFriendIds(opts.viewerId),
    ]);
    const ids = [opts.viewerId, ...follows.map((f) => f.followingId)];
    // Following someone isn't friendship: public profiles, plus friends-only ones of people who are also friends.
    const friendIds = friends.length ? friends : [""];
    filters.push(
      Prisma.sql`u."id" IN (${Prisma.join(ids)})`,
      Prisma.sql`(u."id" = ${opts.viewerId} OR (u."showOnLeaderboards" = TRUE AND (u."profileVisibility" = 'PUBLIC' OR (u."profileVisibility" <> 'PRIVATE' AND u."id" IN (${Prisma.join(friendIds)})))))`,
    );
  } else {
    // Global/country boards are public: friends-only and private profiles stay off them.
    filters.push(Prisma.sql`u."showOnLeaderboards" = TRUE`, Prisma.sql`u."profileVisibility" = 'PUBLIC'`);
    if (scope === "country") {
      if (!opts.country) return [];
      filters.push(Prisma.sql`u."country" = ${opts.country}`);
    }
  }

  const since = period === "weekly" ? startOfWeekUTC() : period === "monthly" ? startOfMonthUTC() : null;
  if (!since) return memberTotalsBoard(filters, metric, limit);
  const trophyFilters = [...filters, Prisma.sql`ut."earnedAt" >= ${since}`, Prisma.sql`NOT EXISTS (SELECT 1 FROM "UserGame" v WHERE v."userId" = ut."userId" AND v."gameId" = t."gameId" AND v."voidedAt" IS NOT NULL)`];
  const where = Prisma.join(trophyFilters, " AND ");

  const orderBy = {
    points: Prisma.sql`points DESC, platinums DESC`,
    platinums: Prisma.sql`platinums DESC, points DESC`,
    golds: Prisma.sql`golds DESC, points DESC`,
    silvers: Prisma.sql`silvers DESC, points DESC`,
    bronzes: Prisma.sql`bronzes DESC, points DESC`,
    rare: Prisma.sql`rare DESC, points DESC`,
    completion: Prisma.sql`completion DESC, games DESC`,
  }[metric];

  // PostgreSQL can't use a column alias in HAVING, so repeat the expression.
  const having =
    metric === "completion"
      ? Prisma.sql`HAVING (SELECT COUNT(*) FROM "UserGame" ug WHERE ug."userId" = u."id") >= ${COMPLETION_MIN_GAMES}`
      : Prisma.empty;

  const rows = await prisma.$queryRaw<MemberRaw[]>`
    SELECT
      u."id" AS "userId", u."username", u."country", u."avatarHue", u."avatar",
      p."onlineId", p."avatarUrl", p."accountId",
      CAST(SUM(CASE t."type" WHEN 'PLATINUM' THEN 300 WHEN 'GOLD' THEN 90 WHEN 'SILVER' THEN 30 ELSE 15 END) AS INTEGER) AS points,
      CAST(SUM(CASE WHEN t."type" = 'PLATINUM' THEN 1 ELSE 0 END) AS INTEGER) AS platinums,
      CAST(SUM(CASE WHEN t."type" = 'GOLD' THEN 1 ELSE 0 END) AS INTEGER) AS golds,
      CAST(SUM(CASE WHEN t."type" = 'SILVER' THEN 1 ELSE 0 END) AS INTEGER) AS silvers,
      CAST(SUM(CASE WHEN t."type" = 'BRONZE' THEN 1 ELSE 0 END) AS INTEGER) AS bronzes,
      CAST(SUM(CASE WHEN t."earnedRate" <= ${ULTRA_RARE_MAX} THEN 1 ELSE 0 END) AS INTEGER) AS rare,
      CAST(COUNT(*) AS INTEGER) AS trophies,
      CAST((SELECT ROUND(AVG(ug."progress")) FROM "UserGame" ug WHERE ug."userId" = u."id") AS INTEGER) AS completion,
      CAST((SELECT COUNT(*) FROM "UserGame" ug WHERE ug."userId" = u."id") AS INTEGER) AS games
    FROM "UserTrophy" ut
    JOIN "Trophy" t ON t."id" = ut."trophyId"
    JOIN "User" u ON u."id" = ut."userId"
    LEFT JOIN "PsnAccount" p ON p."userId" = u."id"
    WHERE ${where}
    GROUP BY u."id", p."onlineId", p."avatarUrl", p."accountId"
    ${having}
    ORDER BY ${orderBy}
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    ...r,
    points: Number(r.points),
    platinums: Number(r.platinums),
    golds: Number(r.golds),
    silvers: Number(r.silvers),
    bronzes: Number(r.bronzes),
    rare: Number(r.rare),
    trophies: Number(r.trophies),
    completion: Number(r.completion ?? 0),
    games: Number(r.games),
  }));
}

export type ViewerRanks = {
  points: number;
  global: { rank: number; of: number };
  country: { code: string; rank: number; of: number } | null;
};

/**
 * Where a signed-in member stands on the all-time trophy points board,
 * worldwide and in their country. Uses Sony's totals when their PSN account
 * is tracked (everyone who has synced is), otherwise the members' board.
 * Null if they have no trophies to rank yet.
 */
export function viewerRanks(user: { id: string; country: string | null; psn: { accountId: string | null } | null }): Promise<ViewerRanks | null> {
  return cached(`ranks:${user.id}:${user.country ?? ""}`, () => workOutRanks(user), { ttlMs: 2 * 60_000, tags: ["boards"] });
}

async function workOutRanks(user: { id: string; country: string | null; psn: { accountId: string | null } | null }): Promise<ViewerRanks | null> {
  const visible = { hidden: false, trophiesPrivate: false } as const;
  const me = user.psn?.accountId ? await prisma.psnPlayer.findUnique({ where: { accountId: user.psn.accountId } }) : null;
  if (me && !me.hidden && !me.trophiesPrivate) {
    const code = me.country ?? user.country;
    const [ahead, total, aheadHere, totalHere] = await Promise.all([
      prisma.psnPlayer.count({ where: { ...visible, points: { gt: me.points } } }),
      prisma.psnPlayer.count({ where: visible }),
      code ? prisma.psnPlayer.count({ where: { ...visible, country: code, points: { gt: me.points } } }) : 0,
      code ? prisma.psnPlayer.count({ where: { ...visible, country: code } }) : 0,
    ]);
    return {
      points: me.points,
      global: { rank: ahead + 1, of: total },
      country: code ? { code, rank: aheadHere + 1, of: Math.max(totalHere, 1) } : null,
    };
  }

  // Not tracked on PSN (demo mode, or never synced): rank among members.
  // The same cached top the leaderboard pages use (a 10,000-row board per profile view was far too big).
  const board = await getLeaderboard({ metric: "points", period: "all", scope: "global", limit: CACHED_PAGES * 50 });
  const mine = board.find((r) => r.userId === user.id);
  if (!mine) return null;
  const here = user.country ? board.filter((r) => r.country === user.country) : [];
  const hereRank = here.findIndex((r) => r.userId === user.id);
  return {
    points: mine.points,
    global: { rank: mine.rank, of: board.length },
    country: user.country && hereRank >= 0 ? { code: user.country, rank: hereRank + 1, of: here.length } : null,
  };
}

/**
 * Where a member sits on an all-time board ranked by PSN totals (points or platinums), however deep: the
 * board's page and the row to jump to. Counts the players ahead with the board's own order, so it costs two
 * small counts instead of reading thousands of rows. Null when they aren't on that board.
 */
export async function deepBoardPosition(
  userId: string,
  opts: { metric: Metric; scope: Scope; country?: string },
  perPage: number,
): Promise<{ page: number; key: string } | null> {
  if (opts.metric !== "points" && opts.metric !== "platinums") return null;
  const acct = await prisma.psnAccount.findFirst({
    where: { userId, verified: true, accountId: { not: null }, user: { showOnLeaderboards: true, profileVisibility: "PUBLIC" } },
    select: { accountId: true },
  });
  if (!acct?.accountId) return null;
  const me = await prisma.psnPlayer.findUnique({ where: { accountId: acct.accountId } });
  if (!me || me.hidden || me.trophiesPrivate) return null;
  const country = opts.scope === "country" ? opts.country : undefined;
  if (opts.scope === "country" && me.country !== country) return null;
  const excluded = (
    await prisma.psnAccount.findMany({
      where: { accountId: { not: null }, user: { OR: [{ showOnLeaderboards: false }, { profileVisibility: { not: "PUBLIC" } }] } },
      select: { accountId: true },
    })
  ).map((e) => e.accountId!);
  const [first, second] = opts.metric === "points" ? (["points", "platinum"] as const) : (["platinum", "points"] as const);
  const ahead = await prisma.psnPlayer.count({
    where: {
      hidden: false,
      trophiesPrivate: false,
      accountId: { notIn: excluded },
      ...(country ? { country } : {}),
      OR: [{ [first]: { gt: me[first] } }, { [first]: me[first], [second]: { gt: me[second] } }],
    },
  });
  return { page: Math.floor(ahead / perPage) + 1, key: userId };
}

/**
 * Works out the boards people open most (the default all-time points board, platinums and this week) so they're
 * in the cache before anyone asks; a board worked out from cold took several seconds on the server. The games
 * cron runs this every 30 minutes; the boards themselves stay fresh for 5 to 30 minutes.
 */
export async function warmBoards() {
  const boards: Opts[] = [
    { metric: "points", period: "all", scope: "global" },
    { metric: "platinums", period: "all", scope: "global" },
    { metric: "points", period: "weekly", scope: "global" },
  ];
  for (const b of boards) await getLeaderboardPage({ ...b, viewerId: null }, 1, 50);
}
