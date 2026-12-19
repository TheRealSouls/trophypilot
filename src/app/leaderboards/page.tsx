import type { Metadata } from "next";
import { Pager } from "@/components/Pager";
import Link from "next/link";
import { redirect } from "next/navigation";
import clsx from "clsx";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { cached } from "@/lib/cache";
import {
  COMPLETION_MIN_GAMES,
  GRADE_METRICS,
  getLeaderboard,
  getLeaderboardPage,
  METRICS,
  PERIODS,
  SCOPES,
  usesPsnTotals,
  viewerRanks,
  cleanApplies,
  type Metric,
  type Period,
  type Scope,
  deepBoardPosition,
} from "@/lib/leaderboard";
import { COUNTRIES, countryName, flag } from "@/lib/countries";
import { isDemoMode } from "@/lib/psn/sync";
import { formatNumber } from "@/lib/utils";
import { shovelwareFamilies } from "@/lib/shovelware";
import { TrophyIcon } from "@/components/TrophyIcon";
import { Avatar, EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Leaderboards", description: "Global, country and friends trophy leaderboards." };
export const dynamic = "force-dynamic";

type Search = { scope?: string; period?: string; metric?: string; country?: string; page?: string; find?: string; clean?: string };

/** Players per page. Pages beyond the first build on the cached top of the board. */
const PER_PAGE = 50;
const MAX_PAGES = 20;

const pickKey = <T extends Record<string, string>>(obj: T, v: string | undefined, fallback: keyof T) =>
  (v && v in obj ? v : fallback) as keyof T;

export default async function LeaderboardsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const scope = pickKey(SCOPES, sp.scope, "global") as Scope;
  const period = pickKey(PERIODS, sp.period, "all") as Period;
  let metric = pickKey(METRICS, sp.metric, "points") as Metric;
  if (metric === "completion" && period !== "all") metric = "points";

  // Every country we have players in, plus the standard list.
  const tracked = await cached(
    "boards:countries",
    () => prisma.psnPlayer.groupBy({ by: ["country"], where: { hidden: false, trophiesPrivate: false, country: { not: null } }, _count: true }),
    { ttlMs: 10 * 60_000, tags: ["boards"] },
  );
  const playersIn = new Map(tracked.map((t) => [t.country!, t._count]));
  const countryCodes = [...new Set([...Object.keys(COUNTRIES), ...playersIn.keys()])].sort((a, b) =>
    countryName(a).localeCompare(countryName(b)),
  );
  const requested = sp.country?.toUpperCase();
  const country = requested && /^[A-Z]{2}$/.test(requested) ? requested : (user?.country ?? "GB");

  const psnTotals = usesPsnTotals({ metric, period, scope });
  // Without shovelware (?clean=1): the games the owner marked come off all-time points and platinums.
  const shovelware = cleanApplies({ metric, period, scope }) ? await shovelwareFamilies() : [];
  const clean = sp.clean === "1" && shovelware.length > 0;
  // All-time boards by PSN totals go as deep as there are tracked players; the others stop at MAX_PAGES.
  const deepBoard = psnTotals && period === "all" && !clean;
  const page = Math.min(deepBoard ? 100_000 : MAX_PAGES, Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1));
  const [{ rows, more }, trackedCount, myRanks] = await Promise.all([
    getLeaderboardPage({ metric, period, scope, country, viewerId: user?.id, clean }, page, PER_PAGE),
    cached(
      `boards:tracked:${scope === "country" ? country : ""}`,
      () => prisma.psnPlayer.count({ where: { hidden: false, trophiesPrivate: false, ...(scope === "country" ? { country } : {}) } }),
      { ttlMs: 10 * 60_000, tags: ["boards"] },
    ),
    user ? viewerRanks(user) : null,
  ]);
  // "Go to my rank" (?find=me): only then is every ranked page read, to find the viewer and jump to their row.
  // Working it out on every visit made each sort or filter click slow for signed-in members.
  let notRanked = false;
  // ?find=me, or ?find=<username> (the rank badges on a profile): jump to that member's row.
  const findId =
    sp.find === "me"
      ? (user?.id ?? null)
      : sp.find
        ? ((await prisma.user.findUnique({ where: { username: sp.find.toLowerCase() }, select: { id: true } }))?.id ?? null)
        : null;
  // All-time boards by PSN totals run to thousands of players: work out the page from the member's place.
  const deep = sp.find && findId && deepBoard ? await deepBoardPosition(findId, { metric, scope, country }, PER_PAGE) : null;
  if (deep) {
    const p = new URLSearchParams({ scope, period, metric, ...(scope === "country" ? { country } : {}), ...(deep.page > 1 ? { page: String(deep.page) } : {}) });
    redirect(`/leaderboards?${p}#rank-${deep.key}`);
  }
  if (sp.find && findId) {
    const all = await getLeaderboard({ metric, period, scope, country, viewerId: user?.id ?? null, limit: MAX_PAGES * PER_PAGE, clean });
    const i = all.findIndex((r) => r.userId === findId);
    if (i >= 0) {
      const p = new URLSearchParams({ scope, period, metric, ...(scope === "country" ? { country } : {}), ...(clean ? { clean: "1" } : {}), ...(i >= PER_PAGE ? { page: String(Math.floor(i / PER_PAGE) + 1) } : {}) });
      redirect(`/leaderboards?${p}#rank-${all[i].key}`);
    }
    notRanked = true;
  }
  // The tracked count says how many pages an all-time board has; other boards show pages while there are more.
  const lastPage = deepBoard ? Math.max(page, Math.ceil(trackedCount / PER_PAGE)) : more ? page + 1 : page;
  // Ultra rares and average completion only show on their own boards.
  const showRare = metric === "rare";
  const showCompletion = metric === "completion";

  const href = (o: Partial<Record<keyof Search, string>>) => {
    const p = new URLSearchParams({ scope, period, metric, ...(scope === "country" ? { country } : {}), ...(clean ? { clean: "1" } : {}), ...o });
    if (p.get("page") === "1" || (!o.page && p.has("page"))) p.delete("page");
    if (p.get("clean") !== "1") p.delete("clean");
    if (!o.find) p.delete("find");
    return `/leaderboards?${p}`;
  };

  // The grade a golds, silvers or bronzes board ranks (its own column shows only there).
  const grade = metric in GRADE_METRICS ? GRADE_METRICS[metric as keyof typeof GRADE_METRICS] : null;
  const gradeCount = (r: (typeof rows)[number]) => (grade === "gold" ? r.golds : grade === "silver" ? r.silvers : r.bronzes);
  const valueOf = (r: (typeof rows)[number]) =>
    metric === "points"
      ? formatNumber(r.points)
      : metric === "platinums"
        ? formatNumber(r.platinums)
        : grade
          ? formatNumber(gradeCount(r))
          : metric === "rare"
          ? r.rare != null
            ? `${formatNumber(r.rare)}${r.rarePartial ? "+" : ""}`
            : "n/a"
          : r.completion != null
            ? `${r.completion}%`
            : "n/a";

  return (
    <div>
      <PageHeader kicker="Compete" title="Leaderboards">
        {period === "all"
          ? "All-time standings"
          : period === "weekly"
            ? "Trophies earned since Monday (UTC)"
            : "Trophies earned this calendar month (UTC)"}
        {scope === "country" && ` in ${countryName(country)}`}
        {scope === "friends" && " among you and your friends"}
        {scope === "following" && " among you and the members you follow"}.
      </PageHeader>

      {user && (
        <section className="card mb-6 p-4" aria-label="Your rank">
          {myRanks ? (
            <>
            <dl className="grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="label">Your global rank</dt>
                <dd className="text-2xl font-bold tabular-nums">
                  #{formatNumber(myRanks.global.rank)}
                  <span className="ml-2 text-sm font-normal text-muted">of {formatNumber(myRanks.global.of)}</span>
                </dd>
              </div>
              <div>
                <dt className="label">
                  Your rank in {myRanks.country ? `${flag(myRanks.country.code)} ${countryName(myRanks.country.code)}` : "your country"}
                </dt>
                <dd className="text-2xl font-bold tabular-nums">
                  {myRanks.country ? (
                    <>
                      #{formatNumber(myRanks.country.rank)}
                      <span className="ml-2 text-sm font-normal text-muted">of {formatNumber(myRanks.country.of)}</span>
                      <Link
                        href={href({ scope: "country", country: myRanks.country.code, period: "all", metric: "points", page: "1", find: "me" })}
                        className="mt-1 block text-sm font-semibold text-accent-text underline-offset-4 hover:underline"
                      >
                        Jump to my country rank
                      </Link>
                    </>
                  ) : (
                    <span className="text-sm font-normal text-muted">
                      Set your country in <Link href="/settings" className="link">Settings</Link>
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="label">Your trophy points</dt>
                <dd className="text-2xl font-bold tabular-nums">{formatNumber(myRanks.points)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted">Ranked on all-time trophy points among the players TrophyPilot tracks.</p>
            </>
          ) : (
            <p className="text-sm text-muted">
              You&apos;re not ranked yet.{" "}
              <Link href="/settings#psn" className="link">
                Link and sync your PSN account
              </Link>{" "}
              to see your global and country rank here.
            </p>
          )}
          {/* Where the viewer is on the board as it's set now (scope, period and ranking). */}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4 text-sm">
            <Link href={href({ find: "me" })} className="btn-primary">
              Go to my rank
            </Link>
            <span className="text-muted" role={notRanked ? "status" : undefined}>
              {notRanked
                ? `${sp.find === "me" ? "You're not" : `${sp.find} isn't`} in the top ${formatNumber(MAX_PAGES * PER_PAGE)} of this board.`
                : `Jumps to your row on this board (${METRICS[metric].toLowerCase()}, ${PERIODS[period].toLowerCase()}${scope === "country" ? `, ${countryName(country)}` : scope === "friends" ? ", friends" : scope === "following" ? ", following" : ", global"}).`}
            </span>
          </div>
        </section>
      )}

      <div className="card mb-6 space-y-4 p-4">
        <Group label="Scope">
          {Object.entries(SCOPES).map(([k, l]) => (
            <Pill key={k} href={href({ scope: k })} active={scope === k}>
              {l}
            </Pill>
          ))}
          {scope === "country" && (
            <form action="/leaderboards" className="flex gap-2 sm:ml-2">
              <input type="hidden" name="scope" value="country" />
              <input type="hidden" name="period" value={period} />
              <input type="hidden" name="metric" value={metric} />
              <select name="country" defaultValue={country} className="input py-1.5" aria-label="Country">
                {countryCodes.map((c) => (
                  <option key={c} value={c}>
                    {flag(c)} {countryName(c)}
                    {playersIn.get(c) ? ` (${formatNumber(playersIn.get(c)!)})` : ""}
                  </option>
                ))}
              </select>
              <button className="btn-ghost py-1.5">Go</button>
            </form>
          )}
        </Group>
        <Group label="Period">
          {Object.entries(PERIODS).map(([k, l]) => (
            <Pill key={k} href={href({ period: k })} active={period === k}>
              {l}
            </Pill>
          ))}
        </Group>
        <Group label="Ranked by">
          {Object.entries(METRICS).map(([k, l]) =>
            k === "completion" && period !== "all" ? null : (
              <Pill key={k} href={href({ metric: k })} active={metric === k}>
                {l}
              </Pill>
            ),
          )}
        </Group>
        {shovelware.length > 0 && (
          <Group label="Games">
            <Pill href={href({ clean: "" })} active={!clean}>
              All games
            </Pill>
            <Pill href={href({ clean: "1" })} active={clean}>
              Without shovelware
            </Pill>
            {clean && (
              <span className="text-xs text-muted sm:ml-2">
                {formatNumber(shovelware.length)} game{shovelware.length === 1 ? "" : "s"} left out. Members who synced them count exactly; other players are
                worked out from their latest 100 games.
              </span>
            )}
          </Group>
        )}
      </div>

      {(scope === "friends" || scope === "following") && !user ? (
        <EmptyState
          title={scope === "friends" ? "Log in to see your friends board" : "Log in to see the members you follow"}
          action={
            <Link href={`/login?next=/leaderboards?scope=${scope}`} className="btn-primary">
              Log in
            </Link>
          }
        />
      ) : rows.length === 0 && page > 1 ? (
        <EmptyState
          title="That's the end of this board"
          action={
            <Link href={href({ page: "1" })} className="btn-ghost">
              Back to the top
            </Link>
          }
        >
          There are fewer than {formatNumber((page - 1) * PER_PAGE + 1)} players ranked here.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="Nobody here yet">
          {psnTotals
            ? period === "all"
              ? `No players ${scope === "country" ? `from ${countryName(country)} ` : ""}have been seen yet. Players are added when someone looks up their PSN profile or they link their account.`
              : `Nobody ${scope === "country" ? `from ${countryName(country)} ` : ""}has gained points since the ${period === "weekly" ? "week" : "month"} started, as far as our refreshes have seen.`
            : scope === "following"
              ? "Nobody you follow has earned trophies in this window yet. Follow members from their profile or the Community page."
              : "No trophies have been earned in this window."}
        </EmptyState>
      ) : (
        <>
          {page === 1 && rows.length >= 3 && (
            <ol className="mb-6 grid grid-cols-3 gap-2 sm:gap-3">
              {rows.slice(0, 3).map((r) => (
                <li
                  key={r.key}
                  className={clsx(
                    "card relative flex min-w-0 flex-col items-center p-3 text-center sm:p-5",
                    r.rank === 1 && "order-2 border-gold/60",
                    r.rank === 2 && "order-1 mt-4 sm:mt-6",
                    r.rank === 3 && "order-3 mt-4 sm:mt-6",
                  )}
                >
                  <span className={clsx("absolute left-3 top-2 text-lg font-bold", r.rank === 1 ? "text-gold" : "text-muted")}>
                    {r.rank}
                  </span>
                  <Avatar name={r.name} hue={r.avatarHue} url={r.avatarUrl} avatar={r.avatar} size={r.rank === 1 ? 56 : 48} />
                  <Link href={r.href} className="mt-2 w-full truncate text-sm font-bold hover:underline hover:underline-offset-4 sm:mt-3 sm:text-base">
                    {r.name} <span className="text-sm">{flag(r.country)}</span>
                  </Link>
                  <div className="text-xs text-muted">
                    Level {r.level}
                    {r.extLevel && r.extLevel > r.level && <> · TrophyPilot {formatNumber(r.extLevel)}</>}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums sm:text-xl">{valueOf(r)}</div>
                  <div className="text-xs text-muted">{METRICS[metric]}</div>
                </li>
              ))}
            </ol>
          )}
          <div className="card overflow-x-auto" role="region" aria-label="Leaderboard table" tabIndex={0}>
            <table className="w-full text-sm md:min-w-[720px]">
              <thead className="border-b border-line bg-surface-2 text-left text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="w-10 px-2 py-3 sm:w-14 sm:px-4">Rank</th>
                  <th className="px-2 py-3 sm:px-4">Hunter</th>
                  <Th wide>Level</Th>
                  <Th active={metric === "points"}>Points</Th>
                  <Th active={metric === "platinums"} wide={metric !== "platinums"}>Plats</Th>
                  {grade && <Th active>{METRICS[metric]}</Th>}
                  {showRare && <Th active>Ultra rares</Th>}
                  <Th wide>Trophies</Th>
                  {showCompletion && <Th active>Avg %</Th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.key} id={`rank-${r.key}`} className={clsx("scroll-mt-24 target:bg-accent/10", r.userId && r.userId === user?.id && "bg-surface-3")}>
                    <td className="px-2 py-2.5 tabular-nums text-muted sm:px-4">{r.rank}</td>
                    <td className="px-2 py-2.5 sm:px-4">
                      <Link
                        href={r.href}
                        className="flex min-w-0 items-center gap-2 font-semibold hover:underline hover:underline-offset-4 sm:gap-2.5"
                      >
                        <Avatar name={r.name} hue={r.avatarHue} url={r.avatarUrl} avatar={r.avatar} size={28} />
                        <span className="max-w-[10rem] truncate sm:max-w-none">{r.name}</span>
                        <span title={countryName(r.country)}>{flag(r.country)}</span>
                        {r.userId && r.userId === user?.id && <span className="chip">You</span>}
                        {r.kind === "member" && r.userId !== user?.id && psnTotals && (
                          <span className="chip hidden sm:inline-flex" title="Has a TrophyPilot account">
                            Member
                          </span>
                        )}
                      </Link>
                    </td>
                    <Td wide>
                      {r.level}
                      {r.extLevel && r.extLevel > r.level && (
                        <span className="block text-[11px] font-semibold text-plat" title="TrophyPilot level: PSN stops at 999, TrophyPilot counts on at 3,600 points a level">
                          {formatNumber(r.extLevel)}
                        </span>
                      )}
                    </Td>
                    <Td active={metric === "points"}>{formatNumber(r.points)}</Td>
                    <Td active={metric === "platinums"} wide={metric !== "platinums"}>
                      <span className="inline-flex items-center gap-1">
                        <TrophyIcon type="PLATINUM" size={13} />
                        {formatNumber(r.platinums)}
                      </span>
                    </Td>
                    {grade && (
                      <Td active>
                        <span className="inline-flex items-center gap-1">
                          <TrophyIcon type={grade.toUpperCase()} size={13} />
                          {formatNumber(gradeCount(r))}
                        </span>
                      </Td>
                    )}
                    {showRare && (
                      <Td active>
                        <RareCount rare={r.rare} partial={r.rarePartial} allTime={period === "all"} />
                      </Td>
                    )}
                    <Td wide>{formatNumber(r.trophies)}</Td>
                    {showCompletion && (
                      <Td active>
                        {r.completion != null ? (
                          `${r.completion}%`
                        ) : (
                          <span className="text-faint" title="Not counted yet">
                            n/a<span className="sr-only">not counted yet</span>
                          </span>
                        )}
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lastPage > 1 && (
            <div className="mt-4 space-y-2">
              <Pager page={page} pages={lastPage} href={(p) => href({ page: String(p) })} label="Leaderboard pages" />
              <p className="text-center text-xs text-muted">
                Ranks {formatNumber((page - 1) * PER_PAGE + 1)} to {formatNumber((page - 1) * PER_PAGE + rows.length)}
              </p>
            </div>
          )}
          {metric === "completion" && (
            <p className="mt-3 text-xs text-faint">Completion rankings require at least {COMPLETION_MIN_GAMES} games.</p>
          )}
          {rows.some((r) => r.rarePartial) && (
            <p className="mt-3 text-xs text-faint">
              A + after the ultra rares means we&apos;re still counting that player&apos;s lists. Each refresh counts more, until
              every list is done.
            </p>
          )}
        </>
      )}
      <div className="mt-4 space-y-1 text-xs text-faint">
        {psnTotals ? (
          <p>
            {period === "all"
              ? "All-time boards use each player's real lifetime totals from PlayStation Network, including players who haven't joined. Average completion comes from their full PSN games list, and ultra rares are counted list by list as we refresh them."
              : `This board ranks what each player gained since the ${period === "weekly" ? "week" : "month"} started, measured between our regular refreshes of their PSN totals, so it includes players who haven't joined.`}{" "}
            The site ranks {formatNumber(trackedCount)} players it has seen so far: anyone whose profile was looked up, linked or
            tracked. Countries come from the player&apos;s PSN account region.
            {isDemoMode() && " In demo mode no PSN players are tracked, so only members appear."}
          </p>
        ) : (
          <p>
            This board needs a full trophy history, so only members who have linked PSN appear on it. Members&apos; countries are
            the ones they chose in settings.
          </p>
        )}
        <p>
          Points: platinum 300, gold 90, silver 30, bronze 15. Ultra rare means 5% of players or fewer have it. Friends-only and
          private profiles stay off global and country boards, and players with private PSN trophies aren&apos;t ranked.
        </p>
      </div>
    </div>
  );
}

/** Ultra rare count; "+" while a tracked player's lists are still being counted. */
function RareCount({ rare, partial, allTime }: { rare: number | null; partial: boolean; allTime: boolean }) {
  if (rare == null)
    return (
      <span className="text-faint" title={allTime ? "Not counted yet" : "Counted all time only for players who haven't joined"}>
        n/a<span className="sr-only">{allTime ? "not counted yet" : "not counted for this period"}</span>
      </span>
    );
  return partial ? (
    <span title="Still counting this player's lists">
      {formatNumber(rare)}+<span className="sr-only"> so far, still counting</span>
    </span>
  ) : (
    <>{formatNumber(rare)}</>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-24 text-xs uppercase tracking-wider text-muted">{label}</span>
      {children}
    </div>
  );
}

function Pill({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={clsx(
        "border px-3 py-1 text-sm",
        active ? "border-accent bg-accent text-white" : "border-line text-muted hover:border-muted hover:text-text",
      )}
    >
      {children}
    </Link>
  );
}

/** `wide`: a column only shown from tablets up, so the board fits a phone without sideways scrolling. */
function Th({ children, active, wide }: { children: React.ReactNode; active?: boolean; wide?: boolean }) {
  return <th className={clsx("px-2 py-3 text-right sm:px-4", active && "text-accent-text", wide && "hidden md:table-cell")}>{children}</th>;
}
function Td({ children, active, wide }: { children: React.ReactNode; active?: boolean; wide?: boolean }) {
  return <td className={clsx("px-2 py-2.5 text-right tabular-nums sm:px-4", active && "font-bold text-text", wide && "hidden md:table-cell")}>{children}</td>;
}
