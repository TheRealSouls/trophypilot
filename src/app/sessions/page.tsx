import type { Metadata } from "next";
import Link from "next/link";
import { plainText } from "@/lib/rich-text";
import { prisma } from "@/lib/db";
import { getSessionUserId } from "@/lib/auth";
import { flag } from "@/lib/countries";
import { openSessionWhere, sessionEnd, sessionState } from "@/lib/sessions";
import { redirect } from "next/navigation";
import { toggleSession } from "@/actions/community";
import { GameArt } from "@/components/art";
import { Avatar, EmptyState, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/client";
import { LocalTime, TimeZoneNote } from "@/components/LocalTime";
import { Globe } from "@/components/Globe";

export const metadata: Metadata = { title: "Sessions", description: "Boosting and co-op sessions for online trophies." };

export default async function SessionsPage({ searchParams }: { searchParams: Promise<{ new?: string; show?: string }> }) {
  const sp = await searchParams;
  // Old "Host a session" links from game pages.
  if (sp.new) redirect(`/sessions/new?game=${encodeURIComponent(sp.new)}`);
  const viewerId = await getSessionUserId();
  // Signed in: sessions for games in your library (any of their lists), plus ones you host or joined. "All" shows everything.
  const showAll = !viewerId || sp.show === "all";
  const myKeys = showAll
    ? []
    : (
        await prisma.userGame.findMany({ where: { userId: viewerId! }, select: { game: { select: { titleKey: true, id: true } } } })
      ).map((g) => g.game.titleKey || g.game.id);
  const mine = showAll
    ? {}
    : {
        OR: [
          { game: { titleKey: { in: myKeys.filter(Boolean) } } },
          { gameId: { in: myKeys } },
          { hostId: viewerId! },
          { members: { some: { userId: viewerId! } } },
        ],
      };
  const now = new Date();
  const [sessions, allCount] = await Promise.all([
    prisma.session.findMany({
      where: { AND: [openSessionWhere(now), mine] },
      orderBy: { startsAt: "asc" },
      include: {
        game: true,
        host: { include: { psn: true } },
        members: { include: { user: { include: { psn: true } } } },
        _count: { select: { trophies: true, comments: true } },
      },
    }),
    showAll ? 0 : prisma.session.count({ where: openSessionWhere(now) }),
  ]);

  return (
    <div>
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <PageHeader kicker="Online trophies" title="Sessions">
            Team up for online, co-op and multiplayer trophies. Join a session or host your own. When it starts, get together in a PlayStation
            party and go for the trophies.
          </PageHeader>
          <TimeZoneNote className="-mt-4 mb-6 text-sm text-muted" />
        </div>
        <Globe className="mb-6 hidden w-36 shrink-0 sm:block lg:mr-8 lg:w-40" />
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {viewerId && (
        <nav aria-label="Which sessions" className="flex flex-wrap gap-2">
          <Link href="/sessions" aria-current={!showAll ? "page" : undefined} className={`chip min-h-7 px-3 ${!showAll ? "chip-active" : ""}`}>
            Games I own
          </Link>
          <Link href="/sessions?show=all" aria-current={showAll ? "page" : undefined} className={`chip min-h-7 px-3 ${showAll ? "chip-active" : ""}`}>
            All sessions
          </Link>
        </nav>
        )}
        <Link href={viewerId ? "/sessions/new" : "/login?next=/sessions/new"} className="btn-primary ml-auto">
          Host a session
        </Link>
      </div>
      <div>
        <div className="grid gap-3 lg:grid-cols-2">
          {sessions.length === 0 &&
            (showAll ? (
              <EmptyState title="No sessions coming up">Be the first to host one.</EmptyState>
            ) : (
              <EmptyState
                title="No sessions for your games"
                action={
                  allCount > 0 ? (
                    <Link href="/sessions?show=all" className="btn-ghost">
                      See all {allCount} sessions
                    </Link>
                  ) : undefined
                }
              >
                Nobody is hosting one for a game in your library right now. Host your own, or look through every session.
              </EmptyState>
            ))}
          {sessions.map((s) => {
            const joined = s.members.some((m) => m.userId === viewerId);
            const full = s.members.length >= s.slots;
            const live = sessionState(s, now) === "live";
            return (
              <article key={s.id} id={s.id} className="card scroll-mt-24 p-5 target:border-accent-text">
                <div className="flex flex-wrap items-start gap-4">
                  <Link href={`/games/${s.game.slug}`} aria-label={s.game.title}>
                    <GameArt title={s.game.title} hue={s.game.coverHue} iconUrl={s.game.iconUrl} size="sm" className="w-14" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold uppercase tracking-wider text-accent-text">
                      {s.game.title} · {s.platform}
                    </div>
                    <h2 className="text-lg font-semibold">
                      <Link href={`/sessions/${s.id}`} className="hover:underline hover:underline-offset-4">
                        {s.title}
                      </Link>
                    </h2>
                    {s.description && <p className="line-clamp-2 text-sm text-muted">{plainText(s.description)}</p>}
                    <div className="mt-2 text-sm">
                      {live ? (
                        <span className="font-semibold text-accent-text">
                          Live now, until <LocalTime date={sessionEnd(s)} timeOnly />
                        </span>
                      ) : (
                        <LocalTime date={s.startsAt} weekday className="font-semibold" />
                      )}{" "}
                      <span className="text-muted">
                        · hosted by{" "}
                        <Link href={`/u/${s.host.username}`} className="underline underline-offset-2 hover:text-text">{s.host.psn?.onlineId ?? s.host.username}</Link>{" "}
                        {flag(s.host.country)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    {live && <span className="chip border-accent-text/50 font-semibold text-accent-text">Live</span>}
                    <span className={`chip ${full ? "border-bad/40 text-bad" : "border-good/40 text-good"}`}>
                      {s.members.length}/{s.slots} {full ? "full" : "joined"}
                    </span>
                    {viewerId ? (
                      (joined || !full) && (
                        <form action={toggleSession}>
                          <input type="hidden" name="sessionId" value={s.id} />
                          <SubmitButton className={joined ? "btn-ghost" : "btn-primary"}>
                            {joined ? (s.hostId === viewerId ? "Cancel session" : "Leave") : "Join"}
                          </SubmitButton>
                        </form>
                      )
                    ) : (
                      <Link href="/login?next=/sessions" className="btn-ghost">Log in to join</Link>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                  {s._count.trophies > 0 && (
                    <span className="chip">
                      {s._count.trophies} target troph{s._count.trophies === 1 ? "y" : "ies"}
                    </span>
                  )}
                  <Link href={`/sessions/${s.id}`} className="chip hover:text-text">
                    {s._count.comments} comment{s._count.comments === 1 ? "" : "s"} · open
                  </Link>
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  {s.members.map((m) => (
                    <Link
                      key={m.userId}
                      href={`/u/${m.user.username}`}
                      title={m.user.psn?.onlineId ?? m.user.username}
                      aria-label={m.user.psn?.onlineId ?? m.user.username}
                    >
                      <Avatar name={m.user.psn?.onlineId ?? m.user.username} hue={m.user.avatarHue} url={m.user.psn?.avatarUrl} avatar={m.user.avatar} size={30} className="ring-surface" />
                    </Link>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
