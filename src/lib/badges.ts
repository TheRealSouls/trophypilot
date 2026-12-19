/**
 * Community badges. The owner edits the list on /forums/badges: each badge is earned by reaching a number
 * of one thing a member does on the site. Stored as one SiteSetting row (BADGES_KEY) and read through a
 * short cache (getBadges in badge-list.ts, kept apart so the editor can use this file in the browser).
 */
export const BADGES_KEY = "badges";
export const BADGES_TAG = "badges";

/** What a badge can ask for, with the words for one and for several. */
export const BADGE_METRICS = {
  posts: { label: "Forum posts (threads and replies)", one: "forum post", many: "forum posts" },
  threads: { label: "Forum threads started", one: "forum thread started", many: "forum threads started" },
  replies: { label: "Forum replies", one: "forum reply", many: "forum replies" },
  guides: { label: "Guides published", one: "guide published", many: "guides published" },
  tips: { label: "Trophy tips shared", one: "trophy tip shared", many: "trophy tips shared" },
  tipUpvotes: { label: "Upvotes on their tips", one: "upvote on their tips", many: "upvotes on their tips" },
  updates: { label: "Community updates posted", one: "community update posted", many: "community updates posted" },
  sessions: { label: "Sessions hosted", one: "session hosted", many: "sessions hosted" },
  clubs: { label: "Clubs joined", one: "club joined", many: "clubs joined" },
} as const;
export type BadgeMetric = keyof typeof BADGE_METRICS;
export type BadgeCounts = Record<BadgeMetric, number>;

export type Badge = { name: string; hint: string; metric: BadgeMetric; min: number };

export const MAX_BADGES = 40;

export const DEFAULT_BADGES: Badge[] = [
  { name: "First post", hint: "Said hello on the forums.", metric: "posts", min: 1 },
  { name: "Conversation starter", hint: "Gets people talking.", metric: "threads", min: 5 },
  { name: "Forum regular", hint: "", metric: "posts", min: 50 },
  { name: "Forum veteran", hint: "", metric: "posts", min: 250 },
  { name: "Guide writer", hint: "Wrote a guide for other hunters.", metric: "guides", min: 1 },
  { name: "Guide master", hint: "", metric: "guides", min: 5 },
  { name: "Tipster", hint: "", metric: "tips", min: 10 },
  { name: "Helpful", hint: "Their tips help other hunters.", metric: "tipUpvotes", min: 10 },
  { name: "Session host", hint: "", metric: "sessions", min: 5 },
  { name: "Town crier", hint: "", metric: "updates", min: 25 },
  { name: "Club member", hint: "Part of a club.", metric: "clubs", min: 1 },
];

/** "50 forum posts", "1 guide published". */
export function badgeRequirement(b: Pick<Badge, "metric" | "min">) {
  const m = BADGE_METRICS[b.metric];
  return `${b.min.toLocaleString("en-GB")} ${b.min === 1 ? m.one : m.many}`;
}

export function badgeEarned(b: Badge, c: BadgeCounts) {
  return (c[b.metric] ?? 0) >= b.min;
}

/** Checks a list from the editor. Returns the cleaned list or what's wrong with it. */
export function checkBadges(raw: unknown): { badges: Badge[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: "That list couldn't be read." };
  if (raw.length > MAX_BADGES) return { error: `Keep it to ${MAX_BADGES} badges.` };
  const out: Badge[] = [];
  const names = new Set<string>();
  for (const [i, r] of raw.entries()) {
    const name = String(r?.name ?? "").trim();
    const hint = String(r?.hint ?? "").trim();
    const metric = String(r?.metric ?? "") as BadgeMetric;
    const min = Number(r?.min);
    const which = name || `Badge ${i + 1}`;
    if (name.length < 2 || name.length > 40) return { error: `${which}: give it a name of 2 to 40 characters.` };
    if (names.has(name.toLowerCase())) return { error: `There are two badges called "${name}".` };
    if (hint.length > 140) return { error: `${which}: keep the description under 140 characters.` };
    if (!(metric in BADGE_METRICS)) return { error: `${which}: pick what it's earned for.` };
    if (!Number.isInteger(min) || min < 1 || min > 1_000_000) return { error: `${which}: the number needs to be a whole number from 1 to 1,000,000.` };
    names.add(name.toLowerCase());
    out.push({ name, hint, metric, min });
  }
  return { badges: out };
}

export function parseBadges(value: string | null): Badge[] {
  if (!value) return DEFAULT_BADGES;
  try {
    const checked = checkBadges(JSON.parse(value));
    return "badges" in checked ? checked.badges : DEFAULT_BADGES;
  } catch {
    return DEFAULT_BADGES;
  }
}
