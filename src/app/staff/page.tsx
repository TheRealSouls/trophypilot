import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSetRole, hasStaffRole, isAdmin, isOwner, needsTwoStep, MODERATOR_MAX_SUSPEND_DAYS, outranks, STAFF_BADGES, type Role } from "@/lib/roles";
import { ACTION_NAMES } from "@/lib/staff";
import { DEFAULT_FORUM_RULES } from "@/lib/forum-rules";
import { FORUM_RULES_KEY, getSeason, getSetting } from "@/lib/site-settings";
import { formatDate, formatNumber, timeAgo } from "@/lib/utils";
import { trophyHref } from "@/lib/trophy-slug";
import { reviewOnlineFlag, setRole, unsuspendMember } from "@/actions/staff";
import { SubmitButton } from "@/components/client";
import { LocalTime } from "@/components/LocalTime";
import { StaffBadge } from "@/components/StaffBadge";
import { Avatar, EmptyState, PageHeader } from "@/components/ui";
import { DeleteAccountForm, HomeBackgroundForm, ImportPlayersForm, SeasonForm, SuspendForm, WarnForm } from "./forms";
import { RulesEditor } from "./RulesEditor";
import { Pager } from "@/components/Pager";
import { parseRules } from "@/lib/forum-rules";
import { queuedCount } from "@/lib/psn/import-queue";
import { DEFAULT_GUIDE_RULES } from "@/lib/guide-rules";
import { GUIDE_RULES_KEY, HOME_BACKGROUND_KEY } from "@/lib/site-settings";
import { GameArt } from "@/components/art";

export const metadata: Metadata = { title: "Staff dashboard", robots: { index: false } };

type Tab = "overview" | "online" | "requests" | "members" | "staff" | "rules" | "home" | "players" | "log";

/**
 * The staff dashboard. Moderators see the community tools (reports, online
 * flags, warnings and short suspensions); admins also manage moderators; the
 * owner also writes the forum and guide rules, appoints admins and can delete accounts.
 */
export default async function StaffPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; who?: string; what?: string; page?: string }> }) {
  const me = await requireUser("/staff");
  if (!hasStaffRole(me)) notFound();
  if (needsTwoStep(me)) return <TwoStepFirst />;
  const sp = await searchParams;
  const tabs: [Tab, string][] = [
    ["overview", "Overview"],
    ["online", "Online flags"],
    ["requests", "Guide requests"],
    ["members", "Members"],
    // The forum and guide rules are the owner's to write.
    ...(isOwner(me) ? ([["rules", "Rules"]] as [Tab, string][]) : []),
    ...(isAdmin(me) ? ([["staff", "Staff"], ["home", "Home and seasons"], ["players", "PSN players"]] as [Tab, string][]) : []),
    ["log", "Audit log"],
  ];
  const tab = (tabs.find(([k]) => k === sp.tab)?.[0] ?? "overview") as Tab;
  const role = STAFF_BADGES[me.role]?.label ?? "Staff";

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader kicker={role} title={isOwner(me) ? "Owner dashboard" : isAdmin(me) ? "Admin dashboard" : "Moderation centre"}>
        {isOwner(me)
          ? "Full access: everything admins can do, plus the forum and guide rules, appointing admins and deleting accounts."
          : isAdmin(me)
            ? "Manage members, moderators and content. The rules, appointing admins and deleting accounts are for the owner."
            : "Review reports and online flags, warn members and give short suspensions. Site settings are for admins."}
      </PageHeader>
      <nav aria-label="Dashboard sections" className="mb-6 flex flex-wrap gap-1.5">
        {tabs.map(([k, l]) => (
          <Link key={k} href={`/staff?tab=${k}`} aria-current={tab === k ? "page" : undefined} className={clsx("chip min-h-8 px-3", tab === k && "chip-active")}>
            {l}
          </Link>
        ))}
        <Link href="/reports" className="chip min-h-8 px-3">
          Reports and guide reviews
        </Link>
      </nav>

      {tab === "overview" && <Overview />}
      {tab === "online" && <OnlineFlags />}
      {tab === "members" && <Members me={me} q={sp.q ?? ""} page={Math.max(1, Number(sp.page) || 1)} />}
      {tab === "staff" && isAdmin(me) && <StaffList me={me} />}
      {tab === "requests" && <GuideRequests />}
      {tab === "rules" && isOwner(me) && <Rules />}
      {tab === "home" && isAdmin(me) && <HomeAndSeasons />}
      {tab === "players" && isAdmin(me) && <ImportPlayers />}
      {tab === "log" && <AuditLog who={sp.who ?? ""} what={sp.what ?? ""} page={Number(sp.page) || 1} />}
    </div>
  );
}

function TwoStepFirst() {
  return (
    <div className="mx-auto max-w-xl py-10">
      <PageHeader kicker="Staff" title="Switch on two-step sign-in first">
        Staff tools need two-step sign-in, so a stolen password alone can't be used to moderate the site.
      </PageHeader>
      <Link href="/settings#two-step" className="btn-primary">
        Set it up in Settings
      </Link>
    </div>
  );
}

/** Add PSN players to the leaderboards from a list of names, level and trophy totals only. */
async function ImportPlayers() {
  const [waiting, added] = await Promise.all([queuedCount(), prisma.psnPlayer.count({ where: { summaryOnly: true } })]);
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_260px]">
      <section className="card p-5">
        <h2 className="mb-1 font-bold">Add PSN players</h2>
        <p className="mb-4 text-sm text-muted">
          Players added here show on the leaderboards with their level and trophy totals, refreshed weekly. Their games aren&apos;t stored, which keeps the
          database small. Up to 100 are added each time the players job runs (about once an hour), one PSN request each, so 10,000 take about four days. Names already tracked are skipped.
        </p>
        <ImportPlayersForm />
      </section>
      <aside className="space-y-3">
        <div className="card p-4">
          <span className="block text-2xl font-bold tabular-nums">{formatNumber(waiting)}</span>
          <span className="text-xs text-muted">Waiting to be added</span>
        </div>
        <div className="card p-4">
          <span className="block text-2xl font-bold tabular-nums">{formatNumber(added)}</span>
          <span className="text-xs text-muted">Added from lists so far</span>
        </div>
      </aside>
    </div>
  );
}

async function Overview() {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [reports, guides, flags, members, newMembers, posts, suspended, requests] = await Promise.all([
    prisma.report.count({ where: { status: "OPEN" } }),
    prisma.guide.count({ where: { status: "PENDING" } }),
    prisma.onlineFlag.count({ where: { status: "PENDING" } }),
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gt: weekAgo } } }),
    prisma.post.count({ where: { createdAt: { gt: weekAgo } } }),
    prisma.user.count({ where: { suspendedUntil: { gt: new Date() } } }),
    prisma.guideRequest.count(),
  ]);
  const cards: [string, number, string?][] = [
    ["Open reports", reports, "/reports"],
    ["Guides waiting", guides, "/reports"],
    ["Online flags waiting", flags, "/staff?tab=online"],
    ["Guide requests", requests, "/staff?tab=requests"],
    ["Members", members, "/staff?tab=members"],
    ["New members this week", newMembers],
    ["Updates this week", posts],
    ["Suspended now", suspended, "/staff?tab=members"],
  ];
  return (
    <div className="space-y-8">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map(([label, n, href]) => {
          const body = (
            <>
              <span className="block text-2xl font-bold tabular-nums">{formatNumber(n)}</span>
              <span className="text-xs text-muted">{label}</span>
            </>
          );
          return (
            <li key={label}>
              {href ? (
                <Link href={href} className="card block p-4 hover:border-line-strong">
                  {body}
                </Link>
              ) : (
                <div className="card p-4">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      <section>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider">Recent staff actions</h2>
        <RecentActions />
        <Link href="/staff?tab=log" className="link mt-2 inline-block text-sm">
          Full audit log
        </Link>
      </section>
    </div>
  );
}

/** Games members asked a guide for, most asked first (a game's stacks count together). */
async function GuideRequests() {
  const rows = await prisma.guideRequest.groupBy({ by: ["gameId"], _count: { _all: true }, _max: { createdAt: true } });
  const games = await prisma.game.findMany({
    where: { id: { in: rows.map((r) => r.gameId) } },
    select: { id: true, slug: true, title: true, titleKey: true, platforms: true, iconUrl: true, coverHue: true, _count: { select: { guides: { where: { status: "PUBLISHED" } } } } },
  });
  const byKey = new Map<string, { game: (typeof games)[number]; n: number; last: Date }>();
  for (const r of rows) {
    const g = games.find((x) => x.id === r.gameId);
    if (!g) continue;
    const key = g.titleKey || g.id;
    const cur = byKey.get(key);
    byKey.set(key, { game: cur?.game ?? g, n: (cur?.n ?? 0) + r._count._all, last: cur && cur.last > r._max.createdAt! ? cur.last : r._max.createdAt! });
  }
  const list = [...byKey.values()].sort((a, b) => b.n - a.n || b.last.getTime() - a.last.getTime());
  if (!list.length) return <EmptyState title="No guide requests yet">Members can ask for a guide on any game that doesn&apos;t have one.</EmptyState>;
  return (
    <ul className="card divide-y divide-line">
      {list.map(({ game, n, last }) => (
        <li key={game.id} className="flex items-center gap-3 px-4 py-3">
          <GameArt title={game.title} hue={game.coverHue} iconUrl={game.iconUrl} size="sm" className="w-10" />
          <div className="min-w-0 flex-1">
            <Link href={`/games/${game.slug}`} className="font-semibold hover:underline hover:underline-offset-4">
              {game.title}
            </Link>
            <div className="text-xs text-muted">
              {game.platforms.split(",").join(" · ")} · last asked {timeAgo(last)}
              {game._count.guides > 0 && " · now has a guide"}
            </div>
          </div>
          <span className="chip tabular-nums">
            {n} request{n === 1 ? "" : "s"}
          </span>
        </li>
      ))}
    </ul>
  );
}

async function OnlineFlags() {
  const flags = await prisma.onlineFlag.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: 100,
    include: {
      user: { select: { username: true } },
      trophy: { select: { id: true, name: true, description: true, online: true, slug: true, game: { select: { slug: true, title: true } } } },
    },
  });
  if (!flags.length) return <EmptyState title="No online flags waiting">When members say a trophy needs online play, it shows up here.</EmptyState>;
  return (
    <ol className="space-y-3">
      {flags.map((f) => (
        <li key={f.id} className="card p-4">
          <div className="flex flex-wrap items-baseline gap-2 text-sm">
            <Link href={f.trophy.slug ? trophyHref(f.trophy.game.slug, f.trophy.slug) : `/trophies/${f.trophy.id}`} className="font-semibold underline underline-offset-2">
              {f.trophy.name}
            </Link>
            <span className="text-muted">{f.trophy.game.title}</span>
            <span className={clsx("chip", f.online ? "border-rare/50 text-rare" : "")}>{f.online ? "Says: needs online" : "Says: doesn't need online"}</span>
            <span className="ml-auto text-xs text-muted">
              by {f.user.username} · {timeAgo(f.createdAt)}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted">{f.trophy.description}</p>
          {f.note && <p className="mt-2 text-sm">“{f.note}”</p>}
          <div className="mt-3 flex gap-2">
            {(["approve", "reject"] as const).map((d) => (
              <form key={d} action={reviewOnlineFlag}>
                <input type="hidden" name="flagId" value={f.id} />
                <input type="hidden" name="decision" value={d} />
                <SubmitButton className={d === "approve" ? "btn-primary px-3 py-1.5 text-xs" : "btn-ghost px-3 py-1.5 text-xs"}>
                  {d === "approve" ? (f.online ? "Approve: mark online" : "Approve: not online") : "Reject"}
                </SubmitButton>
              </form>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

type Me = { id: string; role: string };

const MEMBERS_PER_PAGE = 50;

async function Members({ me, q, page }: { me: Me; q: string; page: number }) {
  const needle = q.trim();
  const [found, suspended, total, everyone] = await Promise.all([
    needle
      ? prisma.user.findMany({
          where: { OR: [{ username: { contains: needle.toLowerCase() } }, { psn: { onlineId: { contains: needle, mode: "insensitive" } } }] },
          take: 10,
          select: memberSelect,
        })
      : [],
    prisma.user.findMany({ where: { suspendedUntil: { gt: new Date() } }, orderBy: { suspendedUntil: "asc" }, take: 50, select: memberSelect }),
    prisma.user.count(),
    // Everyone, newest first: a page at a time, staff only.
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * MEMBERS_PER_PAGE,
      take: MEMBERS_PER_PAGE,
      select: { id: true, username: true, role: true, createdAt: true, suspendedUntil: true, psn: { select: { onlineId: true, verified: true } } },
    }),
  ]);
  const posts = new Map(
    (
      await prisma.forumPost.groupBy({ by: ["authorId"], where: { authorId: { in: everyone.map((u) => u.id) } }, _count: { _all: true } })
    ).map((r) => [r.authorId, r._count._all]),
  );
  const pages = Math.max(1, Math.ceil(total / MEMBERS_PER_PAGE));
  return (
    <div className="space-y-8">
      <form action="/staff" className="flex gap-2" role="search">
        <input type="hidden" name="tab" value="members" />
        <label htmlFor="member-q" className="sr-only">
          Find a member
        </label>
        <input id="member-q" name="q" defaultValue={q} placeholder="Username or PSN ID" className="input max-w-sm" />
        <button className="btn-primary">Find</button>
      </form>
      {needle && (found.length ? <ul className="space-y-3">{found.map((u) => <MemberCard key={u.id} u={u} me={me} />)}</ul> : <EmptyState title={`No member matching "${needle}"`} />)}
      <section>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider">Suspended now ({suspended.length})</h2>
        {suspended.length ? (
          <ul className="space-y-3">
            {suspended.map((u) => (
              <MemberCard key={u.id} u={u} me={me} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Nobody is suspended.</p>
        )}
      </section>
      <section aria-labelledby="all-members">
        <h2 id="all-members" className="mb-1 text-sm font-bold uppercase tracking-wider">
          All members ({formatNumber(total)})
        </h2>
        <p className="mb-3 text-sm text-muted">Newest first. Only staff see this list. Open a member to warn, suspend or change their role.</p>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-semibold">Member</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">PSN</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Role</th>
                <th scope="col" className="px-4 py-2.5 text-right font-semibold">Forum posts</th>
                <th scope="col" className="px-4 py-2.5 font-semibold">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {everyone.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5">
                    <Link href={`/staff?tab=members&q=${encodeURIComponent(u.username)}`} className="font-semibold hover:underline hover:underline-offset-4">
                      {u.username}
                    </Link>
                    {u.suspendedUntil && u.suspendedUntil > new Date() && <span className="ml-2 text-xs font-semibold text-bad">Suspended</span>}
                  </td>
                  <td className="px-4 py-2.5 text-muted">{u.psn ? `${u.psn.onlineId}${u.psn.verified ? "" : " (not verified)"}` : "None"}</td>
                  <td className="px-4 py-2.5">{STAFF_BADGES[u.role]?.label ?? "Member"}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(posts.get(u.id) ?? 0)}</td>
                  <td className="px-4 py-2.5 text-muted">{formatDate(u.createdAt, { day: "numeric", month: "short", year: "numeric" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="mt-4">
            <Pager page={page} pages={pages} href={(p) => `/staff?tab=members&page=${p}`} label="Member pages" />
          </div>
        )}
      </section>
    </div>
  );
}

const memberSelect = {
  id: true,
  username: true,
  role: true,
  createdAt: true,
  suspendedUntil: true,
  suspendReason: true,
  avatarHue: true,
  avatar: true,
  psn: { select: { onlineId: true, avatarUrl: true } },
  _count: { select: { reportsFiled: true, posts: true, forumPosts: true } },
} as const;

type MemberRow = Awaited<ReturnType<typeof prisma.user.findMany<{ select: typeof memberSelect }>>>[number];

function MemberCard({ u, me }: { u: MemberRow; me: Me }) {
  const name = u.psn?.onlineId ?? u.username;
  const suspended = u.suspendedUntil && u.suspendedUntil > new Date();
  const canAct = outranks(me, u);
  const roles = (["USER", "MODERATOR", "ADMIN"] as Role[]).filter((r) => r !== u.role && canSetRole(me, u, r));
  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={name} hue={u.avatarHue} url={u.psn?.avatarUrl} avatar={u.avatar} size={36} />
        <Link href={`/u/${u.username}`} className="font-semibold hover:underline hover:underline-offset-4">
          {name}
        </Link>
        <StaffBadge role={u.role} />
        <span className="text-xs text-muted">
          joined <LocalTime date={u.createdAt} /> · {u._count.posts + u._count.forumPosts} posts
        </span>
        {suspended && (
          <span className="chip border-bad/50 text-bad">
            Suspended until <LocalTime date={u.suspendedUntil!} />
          </span>
        )}
      </div>
      {suspended && u.suspendReason && <p className="mt-2 text-sm text-muted">Reason: {u.suspendReason}</p>}
      {canAct ? (
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <WarnForm userId={u.id} username={name} />
          {suspended ? (
            <form action={unsuspendMember}>
              <input type="hidden" name="userId" value={u.id} />
              <span className="label">Suspension</span>
              <SubmitButton className="btn-ghost px-3 py-1.5 text-xs">Lift the suspension</SubmitButton>
            </form>
          ) : (
            <SuspendForm userId={u.id} username={name} maxDays={isAdmin(me) ? 365 : MODERATOR_MAX_SUSPEND_DAYS} />
          )}
          {roles.length > 0 && (
            <div>
              <span className="label">Role</span>
              <div className="flex flex-wrap gap-2">
                {roles.map((r) => (
                  <form key={r} action={setRole}>
                    <input type="hidden" name="userId" value={u.id} />
                    <input type="hidden" name="role" value={r} />
                    <SubmitButton className="btn-ghost px-3 py-1.5 text-xs">{r === "USER" ? "Remove from staff" : `Make ${STAFF_BADGES[r].label.toLowerCase()}`}</SubmitButton>
                  </form>
                ))}
              </div>
            </div>
          )}
          {isOwner(me) && <DeleteAccountForm userId={u.id} username={u.username} />}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">Staff at your level or above can only be managed by someone ranked higher.</p>
      )}
    </li>
  );
}

async function StaffList({ me }: { me: Me }) {
  const staff = await prisma.user.findMany({
    where: { role: { in: ["OWNER", "ADMIN", "MODERATOR"] } },
    orderBy: [{ role: "asc" }, { username: "asc" }],
    select: memberSelect,
  });
  const order = ["OWNER", "ADMIN", "MODERATOR"];
  staff.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">
        {isOwner(me) ? "You can appoint and remove admins and moderators." : "You can appoint and remove moderators. Only the owner can appoint admins."} To
        appoint someone, find them on the <Link href="/staff?tab=members" className="link">Members</Link> tab.
      </p>
      <ul className="space-y-3">
        {staff.map((u) => (
          <MemberCard key={u.id} u={u} me={me} />
        ))}
      </ul>
    </div>
  );
}

/** Both sets of rules, rule by rule, with who last changed them. Only the owner edits; every save is logged. */
async function Rules() {
  const [forum, guide, history] = await Promise.all([
    prisma.siteSetting.findUnique({ where: { key: FORUM_RULES_KEY } }),
    prisma.siteSetting.findUnique({ where: { key: GUIDE_RULES_KEY } }),
    prisma.staffAction.findMany({
      where: { action: { in: ["rules.edit", "rules.guides"] } },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { actor: { select: { username: true } } },
    }),
  ]);
  const lastBy = async (s: { updatedById: string | null; updatedAt: Date } | null) => {
    if (!s) return null;
    const who = s.updatedById ? await prisma.user.findUnique({ where: { id: s.updatedById }, select: { username: true } }) : null;
    return `Last changed${who ? ` by ${who.username}` : ""} on ${formatDate(s.updatedAt, { day: "numeric", month: "short", year: "numeric" })}.`;
  };
  return (
    <div className="space-y-10">
      <RulesEditor rules={parseRules(forum?.value ?? DEFAULT_FORUM_RULES)} updated={await lastBy(forum)} />
      <RulesEditor kind="guide" rules={parseRules(guide?.value ?? DEFAULT_GUIDE_RULES)} updated={await lastBy(guide)} />
      <section>
        <h2 className="mb-2 font-bold">Recent rule changes</h2>
        {history.length ? (
          <ul className="card divide-y divide-line text-sm">
            {history.map((h) => (
              <li key={h.id} className="px-4 py-2.5">
                <span className="font-semibold">{h.actor?.username ?? "former staff"}</span> {h.action === "rules.edit" ? "changed the forum rules" : "changed the guide rules"}
                <span className="ml-2 text-xs text-muted">
                  <LocalTime date={h.createdAt} />
                </span>
                {h.detail && <p className="text-muted">{h.detail}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No changes logged yet.</p>
        )}
      </section>
    </div>
  );
}

/** The last few staff actions, on the overview. */
async function RecentActions() {
  const rows = await prisma.staffAction.findMany({ orderBy: { createdAt: "desc" }, take: 10, include: { actor: { select: { username: true } } } });
  if (!rows.length) return <p className="text-sm text-muted">No staff actions yet.</p>;
  return (
    <ul className="card divide-y divide-line text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
          <span className="font-semibold">{r.actor?.username ?? "former staff"}</span>
          <span>{ACTION_NAMES[r.action] ?? r.action}</span>
          {r.detail && <span className="min-w-0 truncate text-muted">{r.detail}</span>}
          <span className="ml-auto text-xs text-muted">
            <LocalTime date={r.createdAt} />
          </span>
        </li>
      ))}
    </ul>
  );
}

const LOG_PAGE = 50;

/**
 * Everything staff have done, newest first, for every staff member to see: who, what, when and to what.
 * Filter by person or by kind of action.
 */
async function AuditLog({ who, what, page }: { who: string; what: string; page: number }) {
  const staff = await prisma.user.findMany({ where: { staffActions: { some: {} } }, select: { id: true, username: true }, orderBy: { username: "asc" } });
  const actor = staff.find((s) => s.username === who);
  const where = { ...(actor ? { actorId: actor.id } : {}), ...(what && what in ACTION_NAMES ? { action: what } : {}) };
  const [rows, total] = await Promise.all([
    prisma.staffAction.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * LOG_PAGE, take: LOG_PAGE, include: { actor: { select: { username: true } } } }),
    prisma.staffAction.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / LOG_PAGE));
  const href = (p: number) => `/staff?${new URLSearchParams({ tab: "log", ...(who ? { who } : {}), ...(what ? { what } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  return (
    <div className="space-y-4">
      <form action="/staff" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="log" />
        <label className="text-sm">
          <span className="label">Staff member</span>
          <select name="who" defaultValue={who} className="input w-auto py-1.5">
            <option value="">Everyone</option>
            {staff.map((s) => (
              <option key={s.id} value={s.username}>
                {s.username}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="label">Action</span>
          <select name="what" defaultValue={what} className="input w-auto py-1.5">
            <option value="">Everything</option>
            {Object.entries(ACTION_NAMES).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <button className="btn-ghost">Filter</button>
        <span className="ml-auto text-xs text-muted">{formatNumber(total)} actions</span>
      </form>
      {rows.length ? (
        <ul className="card divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="font-semibold">{r.actor?.username ?? "former staff"}</span>
              <span>{ACTION_NAMES[r.action] ?? r.action}</span>
              {r.detail && <span className="min-w-0 basis-full text-muted sm:basis-auto">{r.detail}</span>}
              <span className="ml-auto text-xs text-muted">
                <LocalTime date={r.createdAt} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No staff actions match.</p>
      )}
      <Pager page={page} pages={pages} href={href} />
    </div>
  );
}

async function HomeAndSeasons() {
  const [season, url] = await Promise.all([getSeason(), getSetting(HOME_BACKGROUND_KEY)]);
  return (
    <div className="space-y-6">
      <section className="card space-y-3 p-5">
        <h2 className="font-bold">Seasonal theme</h2>
        <p className="text-sm text-muted">
          For Christmas, Halloween and other occasions. It adds a small emblem to the logo, a strip of colour under the header
          and a greeting on the home page, for everyone until you switch it off.
        </p>
        <SeasonForm season={season} />
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="font-bold">Home page picture</h2>
        <HomeBackgroundForm url={url} />
      </section>
    </div>
  );
}
