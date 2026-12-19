import { prisma } from "./db";

/**
 * The staff audit trail: who did what to which thing. Every staff action
 * records a line (shown on the staff dashboard), so decisions can be checked
 * later. Failures to log never block the action itself.
 */
export async function logStaff(actorId: string, action: string, target?: { type: string; id: string } | null, detail?: string | null) {
  await prisma.staffAction
    .create({ data: { actorId, action, targetType: target?.type ?? null, targetId: target?.id ?? null, detail: detail?.slice(0, 500) ?? null } })
    .catch((err) => console.error("[staff] couldn't log", action, err));
}

/** How audit lines read on the dashboard. */
export const ACTION_NAMES: Record<string, string> = {
  "report.remove": "Removed reported content",
  "report.dismiss": "Dismissed a report",
  "guide.approve": "Approved a guide",
  "guide.reject": "Sent a guide back",
  "guide.trust": "Changed guide trust",
  "guide.edit": "Edited a member's guide",
  "guide.delete": "Deleted a guide",
  "user.warn": "Warned a member",
  "user.suspend": "Suspended a member",
  "user.unsuspend": "Lifted a suspension",
  "user.delete": "Deleted an account",
  "role.set": "Changed a role",
  "rules.edit": "Edited the forum rules",
  "rules.guides": "Edited the guide rules",
  "home.background": "Changed the home page picture",
  "season.set": "Changed the seasonal theme",
  "game.shovelware": "Marked a game as shovelware",
  "game.not-shovelware": "Took the shovelware mark off a game",
  "badges.edit": "Edited the badges",
  "online.approve": "Approved an online flag",
  "online.reject": "Rejected an online flag",
  "online.set": "Set a trophy's online status",
  "game.obtainable": "Changed obtainability",
  "game.hours": "Set the time to platinum",
  "game.series": "Changed a game's series",
  "comment.remove": "Removed a comment",
  "post.remove": "Removed an update",
  "forum.remove": "Removed a forum post",
  "trophies.void": "Voided a trophy list",
  "trophies.restore": "Restored a voided trophy list",
  "players.import": "Queued PSN players to add",
  "club.delete": "Deleted a club",
  "club.edit": "Edited a club's rules or banner",
  "thread.moderate": "Moderated a thread",
};
