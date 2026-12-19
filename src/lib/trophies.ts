export const TROPHY_TYPES = ["PLATINUM", "GOLD", "SILVER", "BRONZE"] as const;
export type TrophyType = (typeof TROPHY_TYPES)[number];

/** Point values PSN uses for trophy level calculation. */
export const TROPHY_POINTS: Record<TrophyType, number> = {
  PLATINUM: 300,
  GOLD: 90,
  SILVER: 30,
  BRONZE: 15,
};

export const TROPHY_ORDER: Record<string, number> = { PLATINUM: 0, GOLD: 1, SILVER: 2, BRONZE: 3 };

export type RarityKey = "ULTRA_RARE" | "VERY_RARE" | "RARE" | "COMMON";

/** PlayStation's rarity bands. */
export function rarityOf(earnedRate: number): { key: RarityKey; label: string } {
  if (earnedRate <= 5) return { key: "ULTRA_RARE", label: "Ultra Rare" };
  if (earnedRate <= 15) return { key: "VERY_RARE", label: "Very Rare" };
  if (earnedRate <= 50) return { key: "RARE", label: "Rare" };
  return { key: "COMMON", label: "Common" };
}

export const ULTRA_RARE_MAX = 5;

/** PSN trophy levels stop at 999; there is no level 1000. */
export const MAX_TROPHY_LEVEL = 999;

/**
 * Approximation of the PS5 trophy level curve: points required per level grow
 * in bands of 100 levels.
 */
const LEVEL_BANDS: [maxLevel: number, pointsPerLevel: number][] = [
  [99, 60],
  [199, 90],
  [299, 450],
  [399, 900],
  [499, 1350],
  [599, 1800],
  [699, 2250],
  [799, 2700],
  [899, 3150],
  [999, 3600],
];

export function levelFromPoints(points: number): { level: number; progress: number } {
  let level = 1;
  let remaining = points;
  for (const [maxLevel, per] of LEVEL_BANDS) {
    while (level <= maxLevel && remaining >= per) {
      remaining -= per;
      level++;
    }
    if (level <= maxLevel) return { level, progress: Math.floor((remaining / per) * 100) };
  }
  return { level: MAX_TROPHY_LEVEL, progress: 100 };
}

/** Trophy points PSN needs for level 999. */
export const LEVEL_999_POINTS = 1_631_340;
/** PSN's last band, which TrophyPilot carries on past 999. */
export const POINTS_PER_LEVEL_PAST_999 = 3_600;

/**
 * TrophyPilot's level for players at PSN's 999 cap: L = 999 + floor((P - 1,631,340) / 3,600),
 * with progress to the next. Null below level 999. PSN's own level stays the main one shown.
 */
export function extendedLevel(level: number, points: number): { level: number; progress: number } | null {
  if (level < MAX_TROPHY_LEVEL || !(points >= LEVEL_999_POINTS)) return null;
  const past = points - LEVEL_999_POINTS;
  return {
    level: MAX_TROPHY_LEVEL + Math.floor(past / POINTS_PER_LEVEL_PAST_999),
    progress: Math.floor(((past % POINTS_PER_LEVEL_PAST_999) / POINTS_PER_LEVEL_PAST_999) * 100),
  };
}

export function pointsFor(counts: { platinum: number; gold: number; silver: number; bronze: number }) {
  return (
    counts.platinum * TROPHY_POINTS.PLATINUM +
    counts.gold * TROPHY_POINTS.GOLD +
    counts.silver * TROPHY_POINTS.SILVER +
    counts.bronze * TROPHY_POINTS.BRONZE
  );
}

/** How a trophy list can be sorted (TrophyList). */
export type TrophySort = "default" | "rarity" | "common" | "type" | "earned";

/** A ?sort= value from the address, for where a trophy list starts. */
export const sortParam = (s: string | undefined): TrophySort =>
  s === "rarity" || s === "common" || s === "type" || s === "earned" ? s : "default";
