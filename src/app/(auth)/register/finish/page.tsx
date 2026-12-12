import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pendingOAuthSignup, PROVIDER_NAMES, usernameFrom } from "@/lib/oauth";
import { hasHateSpeech } from "@/lib/moderation";
import { SignInHelp } from "@/components/SignInHelp";
import { FinishSignupForm } from "../../forms";

export const metadata: Metadata = { title: "Finish signing up", robots: { index: false } };

/** Someone new signed in with Google or Discord: they pick a username and accept the terms here. */
export default async function FinishSignupPage() {
  if (await getCurrentUser()) redirect("/settings");
  const profile = await pendingOAuthSignup();
  if (!profile) redirect("/register");

  // Suggest their name from the provider, with a number on the end if it's taken.
  let base = usernameFrom(profile.name);
  if (hasHateSpeech(base)) base = usernameFrom("");
  let suggested = base;
  for (let i = 0; i < 5 && (await prisma.user.findUnique({ where: { username: suggested }, select: { id: true } })); i++) {
    suggested = `${base.slice(0, 16)}${Math.floor(100 + Math.random() * 9900)}`;
  }

  return (
    <div className="mx-auto max-w-md pt-4">
      <div className="card p-6 sm:p-8">
        <h1 className="text-xl font-bold">Pick your username</h1>
        <p className="mb-6 mt-1 text-sm text-muted">
          You&apos;re signing up with {PROVIDER_NAMES[profile.provider]} ({profile.label}). One more step, then you can link your PSN.
        </p>
        <FinishSignupForm suggested={suggested} />
        <p className="mt-4 text-center text-sm text-muted">
          Not you? <Link href="/register" className="link">Start again</Link>
        </p>
      </div>
      <SignInHelp lead="Trouble signing up?" className="mt-4 text-center" />
    </div>
  );
}
