"use server";

import { spamCheck } from "@/lib/spam";
import { rateLimit } from "@/lib/rate-limit";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  COMMENTS_OPEN_AFTER_END_MS,
  DEFAULT_MINUTES,
  DURATIONS,
  LATE_START_GRACE_MS,
  MAX_AHEAD_DAYS,
  openSessionWhere,
  sessionEnd,
  sessionState,
} from "@/lib/sessions";
import { logStaff } from "@/lib/staff";
import { notifyRemoval, removalFrom } from "@/lib/removals";
import { requireUser } from "@/lib/auth";
import { verifyFirst } from "@/lib/email";
import { formText, hateSpeechError } from "@/lib/moderation";
import { refreshEstimates } from "@/lib/estimates";
import { isAdmin, isStaff } from "@/lib/forum";
import { hasStaffRole } from "@/lib/roles";
import type { FormState } from "./auth";

// ─── Tips ────────────────────────────────────────────────────────────────────

export async function addTip(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await rateLimit("tip", 10, 10 * 60_000, user.id))) return { error: "You're adding tips quickly. Wait a few minutes." };
  const unverified = verifyFirst(user);
  if (unverified) return { error: unverified };
  const hate = hateSpeechError(...formText(fd));
  if (hate) return { error: hate };
  const spam = await spamCheck(user, "tip", String(fd.get("body") ?? ""));
  if (spam) return { error: spam };
  const body = String(fd.get("body") ?? "").trim();
  const trophyId = (fd.get("trophyId") as string) || null;
  const guideId = (fd.get("guideId") as string) || null;
  const path = String(fd.get("path") ?? "/");
  if (body.length < 10) return { error: "Tips need at least 10 characters." };
  if (body.length > 1000) return { error: "Keep tips under 1,000 characters." };
  if (!trophyId && !guideId) return { error: "Nothing to attach this tip to." };

  await prisma.tip.create({ data: { authorId: user.id, body, trophyId, guideId } });
  revalidatePath(path);
  return { ok: "Thanks, your tip is live." };
}

export async function voteTip(fd: FormData) {
  const user = await requireUser();
  if (!(await rateLimit("tip-vote", 60, 60_000, user.id))) return;
  const tipId = String(fd.get("tipId"));
  const value = fd.get("value") === "-1" ? -1 : 1;
  const existing = await prisma.tipVote.findUnique({ where: { userId_tipId: { userId: user.id, tipId } } });
  if (existing?.value === value) {
    await prisma.tipVote.delete({ where: { userId_tipId: { userId: user.id, tipId } } });
  } else {
    await prisma.tipVote.upsert({
      where: { userId_tipId: { userId: user.id, tipId } },
      create: { userId: user.id, tipId, value },
      update: { value },
    });
  }
  revalidatePath(String(fd.get("path") ?? "/"));
}

// ─── Guides ──────────────────────────────────────────────────────────────────



/** Staff approve a waiting guide, or send it back to its author with a note. */
export async function reviewGuide(fd: FormData) {
  const user = await requireUser("/reports");
  if (!isStaff(user)) return;
  const guide = await prisma.guide.findUnique({ where: { id: String(fd.get("guideId")) }, select: { id: true, slug: true, gameId: true, status: true } });
  if (!guide || guide.status !== "PENDING") return;
  const approve = fd.get("decision") === "approve";
  const note = String(fd.get("note") ?? "").trim().slice(0, 500) || null;
  await prisma.guide.update({
    where: { id: guide.id },
    data: approve ? { status: "PUBLISHED", reviewNote: null, createdAt: new Date() } : { status: "REJECTED", reviewNote: note ?? "Staff didn't approve this guide." },
  });
  await logStaff(user.id, approve ? "guide.approve" : "guide.reject", { type: "GUIDE", id: guide.id }, approve ? null : note);
  if (approve) {
    await refreshEstimates([guide.gameId]);
    revalidatePath("/guides");
    revalidatePath("/games", "layout");
    revalidatePath("/");
  }
  revalidatePath(`/guides/${guide.slug}`);
  revalidatePath("/reports");
}

/** Staff let a member publish guides without approval, or take that back. */
export async function setTrusted(fd: FormData) {
  const user = await requireUser();
  if (!isAdmin(user)) return;
  const target = await prisma.user.findUnique({ where: { id: String(fd.get("userId")) }, select: { id: true, username: true, role: true } });
  if (!target || hasStaffRole(target)) return;
  await prisma.user.update({ where: { id: target.id }, data: { trusted: fd.get("trusted") === "1" } });
  await logStaff(user.id, "guide.trust", { type: "USER", id: target.id }, fd.get("trusted") === "1" ? "trusted" : "not trusted");
  revalidatePath(`/u/${target.username}`);
}

/** Saves a guide to the member's favourites, or removes it. */
export async function toggleGuideFavourite(fd: FormData) {
  const user = await requireUser();
  if (!(await rateLimit("guide-fav", 60, 60_000, user.id))) return;
  const guide = await prisma.guide.findUnique({ where: { id: String(fd.get("guideId")) }, select: { id: true, slug: true } });
  if (!guide) return;
  const key = { userId_guideId: { userId: user.id, guideId: guide.id } };
  if (await prisma.guideFavourite.findUnique({ where: key })) await prisma.guideFavourite.delete({ where: key });
  else await prisma.guideFavourite.create({ data: { userId: user.id, guideId: guide.id } });
  revalidatePath(`/guides/${guide.slug}`);
  revalidatePath(`/u/${user.username}`);
}

// ─── Sessions ────────────────────────────────────────────────────────────────

const sessionSchema = z.object({
  gameId: z.string().min(1, "Pick a game."),
  title: z.string().trim().min(4, "Title is too short.").max(100),
  description: z.string().trim().max(500).optional(),
  platform: z.enum(["PS5", "PS4", "PS3", "PSVITA"]),
  startsAt: z.coerce
    .date({ error: "Pick a date and time for the session." })
    .refine((d) => d.getTime() >= Date.now() - LATE_START_GRACE_MS, "That time has passed. Pick a time from now on.")
    .refine((d) => d.getTime() <= Date.now() + MAX_AHEAD_DAYS * 86_400_000, "Sessions can be planned up to 2 years ahead."),
  durationMinutes: z.coerce
    .number()
    .int()
    .refine((m) => (DURATIONS as readonly number[]).includes(m), "Pick how long the session runs.")
    .default(DEFAULT_MINUTES),
  slots: z.coerce.number().int().min(2).max(16),
});

export async function createSession(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await rateLimit("session", 5, 60 * 60_000, user.id))) return { error: "You've started a few sessions just now. Try again in an hour." };
  const unverified = verifyFirst(user);
  if (unverified) return { error: unverified };
  const hate = hateSpeechError(...formText(fd));
  if (hate) return { error: hate };
  const parsed = sessionSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  // Trophies the session is going for: only ones from the chosen game's list count.
  const wanted = fd.getAll("trophyIds").map(String).filter(Boolean).slice(0, 30);
  const trophies = wanted.length
    ? await prisma.trophy.findMany({ where: { id: { in: wanted }, gameId: parsed.data.gameId }, select: { id: true } })
    : [];
  // At most a handful of upcoming or live sessions per host.
  if ((await prisma.session.count({ where: { hostId: user.id, ...openSessionWhere() } })) >= 5) {
    return { error: "You're hosting 5 sessions already. Cancel one or wait for one to finish." };
  }
  const { durationMinutes, ...data } = parsed.data;
  // A start a few minutes ago (the form took a while) means "now".
  const startsAt = new Date(Math.max(data.startsAt.getTime(), Date.now()));
  const s = await prisma.session.create({
    data: {
      ...data,
      startsAt,
      endsAt: new Date(startsAt.getTime() + durationMinutes * 60_000),
      hostId: user.id,
      members: { create: { userId: user.id } },
      trophies: { create: trophies.map((t) => ({ trophyId: t.id })) },
    },
  });
  revalidatePath("/sessions");
  revalidatePath("/");
  redirect(`/sessions/${s.id}`);
}

export async function addSessionComment(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await rateLimit("session-comment", 10, 60_000, user.id))) return { error: "Slow down a little." };
  const unverified = verifyFirst(user);
  if (unverified) return { error: unverified };
  const hate = hateSpeechError(...formText(fd));
  if (hate) return { error: hate };
  const spam = await spamCheck(user, "session-comment", String(fd.get("body") ?? ""));
  if (spam) return { error: spam };
  const sessionId = String(fd.get("sessionId"));
  const body = String(fd.get("body") ?? "").trim();
  if (body.length < 2) return { error: "Write something first." };
  if (body.length > 1000) return { error: "Keep comments under 1,000 characters." };
  const session = await prisma.session.findUnique({ where: { id: sessionId }, select: { startsAt: true, endsAt: true } });
  if (!session) return { error: "That session was cancelled." };
  if (Date.now() > sessionEnd(session).getTime() + COMMENTS_OPEN_AFTER_END_MS) return { error: "Comments closed a day after the session ended." };
  await prisma.sessionComment.create({ data: { sessionId, authorId: user.id, body } });
  revalidatePath(`/sessions/${sessionId}`);
  return { ok: "Comment posted." };
}

export async function deleteSessionComment(fd: FormData) {
  const user = await requireUser();
  const c = await prisma.sessionComment.findUnique({ where: { id: String(fd.get("commentId")) }, include: { session: { select: { hostId: true } } } });
  // The author, the session's host or an admin can remove a comment.
  if (!c || (c.authorId !== user.id && c.session.hostId !== user.id && !isStaff(user))) return;
  await prisma.sessionComment.delete({ where: { id: c.id } });
  if (c.authorId !== user.id && c.session.hostId !== user.id) {
    await notifyRemoval({ authorId: c.authorId, actorId: user.id, what: "your comment on a session", excerpt: c.body, url: `/sessions/${c.sessionId}`, removal: removalFrom(fd) });
  }
  revalidatePath(`/sessions/${c.sessionId}`);
}

export async function toggleSession(fd: FormData) {
  const user = await requireUser();
  if (!(await rateLimit("session-join", 30, 10 * 60_000, user.id))) return;
  const sessionId = String(fd.get("sessionId"));
  const session = await prisma.session.findUnique({ where: { id: sessionId }, include: { _count: { select: { members: true } } } });
  if (!session) return;
  // Once it's over the line-up is history: nobody joins or leaves.
  if (sessionState(session) === "ended") return;
  const member = await prisma.sessionMember.findUnique({ where: { sessionId_userId: { sessionId, userId: user.id } } });
  if (member) {
    if (session.hostId === user.id) {
      // The host leaving cancels the session.
      await prisma.session.delete({ where: { id: sessionId } });
      revalidatePath("/sessions", "layout");
      revalidatePath("/");
      redirect("/sessions");
    }
    await prisma.sessionMember.delete({ where: { sessionId_userId: { sessionId, userId: user.id } } });
  } else if (session._count.members < session.slots) {
    await prisma.sessionMember.create({ data: { sessionId, userId: user.id } });
  }
  revalidatePath("/sessions", "layout");
}

/** The host ends a live session early (everyone's done, or it fell through). */
export async function endSessionNow(fd: FormData) {
  const user = await requireUser();
  const sessionId = String(fd.get("sessionId"));
  const session = await prisma.session.findUnique({ where: { id: sessionId }, select: { hostId: true, startsAt: true, endsAt: true } });
  if (!session || session.hostId !== user.id || sessionState(session) !== "live") return;
  await prisma.session.update({ where: { id: sessionId }, data: { endsAt: new Date() } });
  revalidatePath("/sessions", "layout");
  revalidatePath("/");
}
