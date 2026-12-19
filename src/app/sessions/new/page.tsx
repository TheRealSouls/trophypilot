import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getSessionUserId } from "@/lib/auth";
import { durationLabel, DEFAULT_MINUTES } from "@/lib/sessions";
import { PageHeader } from "@/components/ui";
import { SessionForm } from "../SessionForm";

export const metadata: Metadata = { title: "Host a session" };

export default async function NewSessionPage({ searchParams }: { searchParams: Promise<{ game?: string }> }) {
  const sp = await searchParams;
  const viewerId = await getSessionUserId();
  if (!viewerId) redirect(`/login?next=${encodeURIComponent(`/sessions/new${sp.game ? `?game=${sp.game}` : ""}`)}`);
  const initialGame = sp.game ? await prisma.game.findUnique({ where: { id: sp.game }, select: { id: true, title: true, platforms: true } }) : null;
  return (
    <div className="mx-auto max-w-5xl">
      <nav className="mb-4 text-sm text-muted">
        <Link href="/sessions" className="hover:text-text">Sessions</Link>
        <span className="mx-1">/</span>
        <span>Host a session</span>
      </nav>
      <PageHeader kicker="Sessions" title="Host a session">
        Pick the game and a time, and other hunters can join. Everyone gets a reminder on the day. Sessions run for{" "}
        {durationLabel(DEFAULT_MINUTES)} unless you pick another length, and you can end yours early.
      </PageHeader>
      <section className="card p-5 sm:p-6">
        <SessionForm initialGame={initialGame} />
      </section>
    </div>
  );
}
