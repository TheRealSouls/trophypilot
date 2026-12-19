import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { createSession, getCurrentUser, startPendingSignIn } from "@/lib/auth";
import { isDemoAccount } from "@/lib/demo";
import { rateLimit } from "@/lib/rate-limit";
import { emailConfirmed } from "@/lib/email";
import { dbProvider, finishOAuth, isProvider, providerEnabled, startOAuthSignup } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/**
 * Where Google or Discord sends people back. Three outcomes:
 * - connecting from Settings: the account is linked to the member who is signed in;
 * - a linked account (or a matching, confirmed email): that member is signed in, through the
 *   authenticator step if they have one;
 * - someone new: they pick a username on /register/finish.
 * Problems go back to the log-in page (or Settings) with a short code the page turns into a sentence.
 */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isProvider(provider) || !providerEnabled(provider)) notFound();
  if (!(await rateLimit("oauth", 20, 15 * 60_000))) redirect("/login?oauth=rate");

  const result = await finishOAuth(provider, new URL(req.url).searchParams);
  const me = await getCurrentUser();
  const fail = (code: string) => redirect(result?.link || me ? `/settings?oauth=${code}#sign-in` : `/login?oauth=${code}`);
  if (!result) return fail("failed");
  const { profile, next, link } = result;
  const p = dbProvider(provider);
  const linked = await prisma.oAuthAccount.findUnique({
    where: { provider_providerId: { provider: p, providerId: profile.providerId } },
    select: { userId: true },
  });

  // Connecting from Settings.
  if (link || me) {
    if (!me) redirect("/login?next=/settings%23sign-in");
    if (isDemoAccount(me)) return fail("demo");
    if (linked) return fail(linked.userId === me.id ? "already" : "taken");
    const other = await prisma.oAuthAccount.findUnique({ where: { userId_provider: { userId: me.id, provider: p } }, select: { id: true } });
    if (other) return fail("replace");
    await prisma.oAuthAccount.create({ data: { userId: me.id, provider: p, providerId: profile.providerId, label: profile.label } });
    redirect(`/settings?oauth=connected-${provider}#sign-in`);
  }

  let userId = linked?.userId ?? null;
  if (!userId) {
    if (!profile.email) return fail("no-email");
    const existing = await prisma.user.findUnique({ where: { email: profile.email }, select: { id: true, email: true, emailVerifiedAt: true, createdAt: true } });
    if (existing) {
      // Only join up with an account whose owner has confirmed this address (or joined before confirmation
      // existed), so a sign-up made with someone else's email can't be joined to theirs.
      if (!emailConfirmed(existing) || isDemoAccount(existing)) return fail("exists");
      if (await prisma.oAuthAccount.findUnique({ where: { userId_provider: { userId: existing.id, provider: p } }, select: { id: true } })) return fail("exists");
      await prisma.$transaction([
        prisma.oAuthAccount.create({ data: { userId: existing.id, provider: p, providerId: profile.providerId, label: profile.label } }),
        // Google or Discord has just confirmed the address too.
        ...(existing.emailVerifiedAt ? [] : [prisma.user.update({ where: { id: existing.id }, data: { emailVerifiedAt: new Date() } })]),
      ]);
      userId = existing.id;
    } else {
      await startOAuthSignup(profile);
      redirect("/register/finish");
    }
  }

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, totpEnabledAt: true, totpSecret: true } });
  if (!user) return fail("failed");
  if (user.totpEnabledAt && user.totpSecret) {
    await startPendingSignIn(user.id, next);
    redirect("/login/verify");
  }
  await createSession(user.id);
  redirect(next ?? `/u/${user.username}`);
}
