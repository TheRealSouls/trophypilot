"use client";

import { useEffect, useMemo, useState } from "react";
import { createSession } from "@/actions/community";
import { SubmitButton, useKeepValuesAction } from "@/components/client";
import { FormMessage } from "@/components/ui";
import { GamePicker, type PickedGame } from "@/components/GamePicker";
import { RichTextArea } from "@/components/RichTextArea";
import { DEFAULT_MINUTES, DURATIONS, durationLabel, LATE_START_GRACE_MS, MAX_AHEAD_DAYS } from "@/lib/sessions";

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Reads the date and time boxes as a local time. Half-typed or impossible values (a 5-digit year) give null. */
function readStart(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fromNow(ms: number) {
  const min = Math.round(ms / 60_000);
  if (min <= 1) return "starts now";
  if (min < 60) return `starts in ${min} minutes`;
  const h = Math.round(min / 60);
  if (h < 48) return `starts in ${h} hour${h === 1 ? "" : "s"}`;
  const days = Math.round(h / 24);
  if (days < 60) return `starts in ${days} days`;
  if (days < 548) return `starts in about ${Math.round(days / 30.4)} months`;
  return "starts in about 2 years";
}

/** Shortcuts for the usual times. Evenings are 20:00 local. */
function quickPicks(now: Date) {
  const at = (days: number, h: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(h, 0, 0, 0);
    return d;
  };
  const picks: { label: string; when: Date }[] = [
    { label: "Now", when: now },
    { label: "In 1 hour", when: new Date(now.getTime() + 3_600_000) },
  ];
  if (now.getHours() < 19 || (now.getHours() === 19 && now.getMinutes() < 30)) picks.push({ label: "Tonight 20:00", when: at(0, 20) });
  picks.push({ label: "Tomorrow 20:00", when: at(1, 20) });
  const toSaturday = (6 - now.getDay() + 7) % 7 || 7;
  if (toSaturday > 1) picks.push({ label: "Saturday 20:00", when: at(toSaturday, 20) });
  return picks;
}

export function SessionForm({ initialGame }: { initialGame?: PickedGame | null }) {
  const [state, form, pending] = useKeepValuesAction(createSession, null);
  const [game, setGame] = useState<PickedGame | null>(initialGame ?? null);
  const [trophies, setTrophies] = useState<{ id: string; name: string; type: string; hidden: boolean }[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  // Filled in once the page is in the browser: the server doesn't know the visitor's time zone.
  const [now, setNow] = useState<Date | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [minutes, setMinutes] = useState(DEFAULT_MINUTES);

  useEffect(() => {
    const d = new Date();
    setNow(d);
    setDate(dayOf(d));
    setTime(timeOf(d));
    // Keep "now" current so the summary and the checks don't go stale while the form is open.
    const tick = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(tick);
  }, []);

  // The chosen game's trophies, so the host can tick the ones the session is for.
  useEffect(() => {
    setTrophies([]);
    setPicked([]);
    if (!game) return;
    const ctrl = new AbortController();
    fetch(`/api/games/${game.id}/trophies`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d: { trophies: typeof trophies }) => setTrophies(d.trophies ?? []))
      .catch(() => {});
    return () => ctrl.abort();
  }, [game]);
  const platforms = game?.platforms.split(",").filter((p) => ["PS5", "PS4", "PS3", "PSVITA"].includes(p)) ?? [];
  const platformOptions = platforms.length ? platforms : ["PS5", "PS4"];

  const start = readStart(date, time);
  const latest = now ? new Date(now.getTime() + MAX_AHEAD_DAYS * 86_400_000) : null;
  const problem = !now
    ? null
    : !start
      ? "Pick a date and time."
      : start.getTime() < now.getTime() - LATE_START_GRACE_MS
        ? "That time has passed. Pick a time from now on."
        : start > latest!
          ? "Sessions can be planned up to 2 years ahead."
          : null;
  const summary = useMemo(() => {
    if (!start || !now || problem) return null;
    const begins = new Date(Math.max(start.getTime(), now.getTime()));
    const ends = new Date(begins.getTime() + minutes * 60_000);
    const day = begins.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...(begins.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
    const endDay = dayOf(ends) !== dayOf(begins) ? ` ${ends.toLocaleDateString("en-GB", { weekday: "short" })}` : "";
    return `${day}, ${timeOf(begins)} to${endDay} ${timeOf(ends)} your time. It ${fromNow(begins.getTime() - now.getTime())}.`;
  }, [start, now, minutes, problem]);

  return (
    <form {...form} className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="min-w-0 space-y-4">
        <GamePicker name="gameId" initial={initialGame} onChange={setGame} required />
        <div>
          <label htmlFor="s-title" className="label">
            Title
          </label>
          <input id="s-title" name="title" required minLength={4} maxLength={100} placeholder="Boosting: Ranked Up" className="input" />
        </div>
        <div>
          <label htmlFor="s-desc" className="label">
            Details
          </label>
          <RichTextArea id="s-desc" name="description" maxLength={500} rows={4} className="input" placeholder="Mic? Region? The plan, and how you'll get everyone together (a PlayStation party, a Discord server)?" />
        </div>
        {trophies.length > 0 && (
          <fieldset>
            <legend className="label">Trophies you&apos;re going for ({picked.length} picked)</legend>
            <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
              {trophies.map((t) => (
                <label key={t.id} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-2">
                  <input
                    type="checkbox"
                    name="trophyIds"
                    value={t.id}
                    checked={picked.includes(t.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))}
                    className="mt-1 accent-[var(--color-accent)]"
                  />
                  <span className="min-w-0">
                    <span className="block truncate">{t.name}</span>
                    <span className="block text-xs capitalize text-muted">
                      {t.type.toLowerCase()}
                      {t.hidden ? " · hidden" : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>

      <div className="space-y-4 lg:rounded-xl lg:border lg:border-line lg:bg-surface-2 lg:p-5">
        <fieldset>
          <legend className="label">When</legend>
          {now && (
            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Quick picks">
              {quickPicks(now).map((p) => {
                const on = date === dayOf(p.when) && time === timeOf(p.when);
                return (
                  <button
                    key={p.label}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setDate(dayOf(p.when));
                      setTime(timeOf(p.when));
                    }}
                    className={`chip min-h-8 px-3 ${on ? "chip-active" : ""}`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <div>
              <label htmlFor="s-date" className="sr-only">
                Date
              </label>
              <input
                id="s-date"
                type="date"
                required
                className="input"
                value={date}
                min={now ? dayOf(now) : undefined}
                max={latest ? dayOf(latest) : undefined}
                onChange={(e) => setDate(e.target.value)}
                aria-describedby="s-when"
              />
            </div>
            <div>
              <label htmlFor="s-time" className="sr-only">
                Time
              </label>
              <input id="s-time" type="time" required className="input" value={time} onChange={(e) => setTime(e.target.value)} aria-describedby="s-when" />
            </div>
          </div>
          <p id="s-when" aria-live="polite" className={`mt-2 text-sm ${problem ? "text-bad" : "text-muted"}`}>
            {problem ?? summary ?? " "}
          </p>
          {/* Sent as an exact moment worked out in the browser, so the host's time zone is taken into account. */}
          <input type="hidden" name="startsAt" value={start && !problem ? start.toISOString() : ""} />
        </fieldset>
        <div>
          <label htmlFor="s-length" className="label">
            How long
          </label>
          <select id="s-length" name="durationMinutes" className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {durationLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="s-platform" className="label">
              Platform
            </label>
            <select id="s-platform" name="platform" className="input">
              {platformOptions.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="s-slots" className="label">
              Players
            </label>
            <input id="s-slots" name="slots" type="number" min={2} max={16} defaultValue={4} className="input" />
          </div>
        </div>
        <FormMessage state={state} />
        <SubmitButton className="btn-primary w-full" pending={pending} disabled={!!problem}>
          Create session
        </SubmitButton>
      </div>
    </form>
  );
}
