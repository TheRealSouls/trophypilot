import type { Prisma } from "@prisma/client";

/**
 * A session's life, in one place:
 * - Hosts can plan one up to 2 years ahead, starting from now.
 * - It runs for the length the host picked (30 minutes to 12 hours, 2 hours if they didn't).
 * - It's live from its start until its end. The host can end it early or cancel it beforehand.
 * - Joining and leaving close when it ends, and it drops off the lists.
 * - Its page stays, and comments stay open for a day after it ends (to say thanks or plan a rerun).
 */
export const MAX_AHEAD_DAYS = 730;
export const DEFAULT_MINUTES = 120;
export const DURATIONS = [30, 60, 90, 120, 180, 240, 360, 480, 720] as const;
export const COMMENTS_OPEN_AFTER_END_MS = 24 * 3_600_000;
/** A start time this far in the past still counts as "now" (the form takes a while to fill in). */
export const LATE_START_GRACE_MS = 15 * 60_000;

export function durationLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} hour${h === 1 ? "" : "s"}`;
}

type Timed = { startsAt: Date; endsAt: Date | null };

/** Sessions made before end times existed ran for the default length. */
export function sessionEnd(s: Timed) {
  return s.endsAt ?? new Date(s.startsAt.getTime() + DEFAULT_MINUTES * 60_000);
}

export type SessionState = "upcoming" | "live" | "ended";

export function sessionState(s: Timed, now = new Date()): SessionState {
  if (now < s.startsAt) return "upcoming";
  return now < sessionEnd(s) ? "live" : "ended";
}

/** Sessions that haven't ended yet: upcoming and live. */
export function openSessionWhere(now = new Date()): Prisma.SessionWhereInput {
  return {
    OR: [{ endsAt: { gt: now } }, { endsAt: null, startsAt: { gt: new Date(now.getTime() - DEFAULT_MINUTES * 60_000) } }],
  };
}
