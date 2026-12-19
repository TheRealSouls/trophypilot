import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hasStaffRole, isAdmin } from "@/lib/roles";
import { unreadConversations } from "@/lib/community";
import { unreadNotifications } from "@/lib/notifications";
import { getSeason } from "@/lib/site-settings";

export const dynamic = "force-dynamic";

/**
 * Who is signed in, for the navbar and theme (src/components/session.tsx).
 * Pages don't read the session themselves, so they can be served from cache;
 * this small request fills in the account parts afterwards.
 */
export async function GET() {
  // The seasonal theme rides along, so pages stay cacheable and it costs no extra request (src/lib/seasons.ts).
  const [user, season] = await Promise.all([getCurrentUser(), getSeason().catch(() => null)]);
  if (!user) return NextResponse.json({ user: null, season }, { headers: { "Cache-Control": "private, no-store" } });
  // Staff who still need to switch on two-step sign-in see the menu too, so they find out how.
  const admin = hasStaffRole(user);
  const [pending, unread, reports, notifications] = await Promise.all([
    prisma.friendship.count({ where: { addresseeId: user.id, status: "PENDING" } }),
    unreadConversations(user.id),
    // Staff see how much is waiting for them: reports, guides to review and online flags.
    admin
      ? Promise.all([
          prisma.report.count({ where: { status: "OPEN" } }),
          prisma.guide.count({ where: { status: "PENDING" } }),
          prisma.onlineFlag.count({ where: { status: "PENDING" } }),
        ]).then((n) => n.reduce((a, b) => a + b, 0))
      : 0,
    unreadNotifications(user).catch(() => 0),
  ]);
  return NextResponse.json(
    {
      user: {
        id: user.id,
        username: user.username,
        name: user.psn?.verified ? user.psn.onlineId : user.username,
        avatar: user.avatar,
        avatarUrl: user.psn?.avatarUrl ?? null,
        avatarHue: user.avatarHue,
        psnVerified: !!user.psn?.verified,
        admin,
        siteAdmin: isAdmin(user),
        pending,
        unread,
        reports,
        notifications,
        theme: user.theme === "dark" ? "dark" : "light",
      },
      season,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
