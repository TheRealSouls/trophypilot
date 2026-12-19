import { prisma } from "./db";

/** Forum threads and replies per page. */
export const THREADS_PER_PAGE = 25;
export const POSTS_PER_PAGE = 20;

// Who counts as staff lives in lib/roles.ts; re-exported here for the many pages that import it from the forum helpers.
export { isAdmin, isStaff } from "./roles";
import { STAFF_BADGES } from "./roles";

/** The badge text shown next to staff names (Owner, Administrator, Moderator). */
export const staffTitle = (role: string | null | undefined) => (role ? (STAFF_BADGES[role]?.label ?? null) : null);

/** The tabs across the top of the forum pages. */
export const FORUM_TABS = [
  { key: "forums", label: "Forums", href: "/forums" },
  { key: "rules", label: "Forum rules", href: "/forums/rules" },
  { key: "badges", label: "Badges", href: "/forums/badges" },
  { key: "staff", label: "Forum staff", href: "/forums/staff" },
];

/** Moderators and up also get the members list (it lives on the staff dashboard). */
export const forumTabsFor = (viewer: { role: string } | null | undefined) =>
  viewer && ["MODERATOR", "ADMIN", "OWNER"].includes(viewer.role) ? [...FORUM_TABS, { key: "members", label: "Members", href: "/staff?tab=members" }] : FORUM_TABS;

/** Shown in place of a deleted account's name. */
export const DELETED_USER = "deleted user";

/**
 * Top-level sections with their sub-sections, each with thread and post
 * counts and the most recent thread, for the forum index.
 */
export async function forumIndex() {
  // Not every game's own forum (there can be thousands): those show as the most active few under "Game forums".
  const sections = await prisma.forumSection.findMany({
    where: { gameKey: null },
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: { id: true, slug: true, name: true, description: true, parentId: true, adminOnly: true },
  });
  const gameSections = await prisma.forumSection.findMany({
    where: { gameKey: { not: null }, threads: { some: {} } },
    select: { id: true, slug: true, name: true, description: true, parentId: true, adminOnly: true },
  });
  const [counts, latest] = await Promise.all([
    prisma.forumThread.groupBy({ by: ["sectionId"], _count: { _all: true }, _sum: { postCount: true } }),
    // The newest thread activity per section.
    prisma.forumThread.findMany({
      distinct: ["sectionId"],
      orderBy: [{ sectionId: "asc" }, { lastPostAt: "desc" }],
      select: { id: true, title: true, sectionId: true, lastPostAt: true },
    }),
  ]);
  const stats = new Map(counts.map((c) => [c.sectionId, { threads: c._count._all, posts: c._sum.postCount ?? 0 }]));
  const last = new Map(latest.map((t) => [t.sectionId, t]));

  const withStats = [...sections, ...gameSections].map((s) => ({
    ...s,
    threads: stats.get(s.id)?.threads ?? 0,
    posts: stats.get(s.id)?.posts ?? 0,
    latest: last.get(s.id) ?? null,
  }));
  type Row = (typeof withStats)[number];
  // A top-level section's totals include its sub-sections.
  const rollUp = (s: Row, kids: Row[]) => {
    const all = [s, ...kids];
    const newest = all.map((x) => x.latest).filter((x): x is NonNullable<Row["latest"]> => !!x);
    newest.sort((a, b) => b.lastPostAt.getTime() - a.lastPostAt.getTime());
    return {
      threads: all.reduce((n, x) => n + x.threads, 0),
      posts: all.reduce((n, x) => n + x.posts, 0),
      latest: newest[0] ?? null,
    };
  };
  return withStats
    .filter((s) => !s.parentId)
    .map((s) => {
      const all = withStats.filter((c) => c.parentId === s.id);
      // Game forums: the totals cover every game, but only the 8 most recently active are listed.
      const children =
        s.slug === "game-forums"
          ? [...all].sort((a, b) => (b.latest?.lastPostAt.getTime() ?? 0) - (a.latest?.lastPostAt.getTime() ?? 0)).slice(0, 8)
          : all;
      return { ...s, children, total: rollUp(s, all) };
    });
}

/** "general-discussion", or "general-discussion-2" if taken. */
export async function uniqueSectionSlug(base: string, exceptId?: string) {
  // These are pages of their own under /forums.
  if (!base || ["new", "manage", "thread", "rules", "staff", "user", "search", "for"].includes(base)) base = `${base || "section"}-forum`;
  let slug = base;
  for (let i = 2; ; i++) {
    const hit = await prisma.forumSection.findUnique({ where: { slug }, select: { id: true } });
    if (!hit || hit.id === exceptId) return slug;
    slug = `${base}-${i}`;
  }
}
