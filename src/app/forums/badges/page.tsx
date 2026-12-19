import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { badgeEarned, badgeRequirement, type BadgeCounts } from "@/lib/badges";
import { getBadges } from "@/lib/badge-list";
import { reputationOf } from "@/lib/community";
import { forumTabsFor } from "@/lib/forum";
import { isOwner } from "@/lib/roles";
import { PageHeader, TabLinks } from "@/components/ui";
import { BadgeEditor } from "./BadgeEditor";

export const metadata: Metadata = { title: "Badges", description: "Every community badge on TrophyPilot and how to earn it." };

export default async function BadgesPage() {
  const [badges, viewer] = await Promise.all([getBadges(), getCurrentUser()]);
  const rep = viewer ? await reputationOf(viewer.id) : null;
  const counts: BadgeCounts | null = rep ? { ...rep.counts, posts: rep.counts.threads + rep.counts.replies } : null;
  const owner = !!viewer && isOwner(viewer);

  return (
    <div>
      <PageHeader kicker="Community" title="Badges">
        Badges show on your forum profile and next to your posts. You earn them by taking part: posting on the forums, writing guides, sharing
        tips, hosting sessions and joining clubs. They come straight away, and deleting the posts that earned one takes it away again.
      </PageHeader>
      <div className="mb-6">
        <TabLinks tabs={forumTabsFor(viewer)} active="badges" />
      </div>
      {rep && (
        <p className="mb-4 text-sm">
          You have <span className="font-semibold">{rep.badges.length}</span> of {badges.length}.{" "}
          <Link href={`/forums/user/${viewer!.username}`} className="link">
            See your forum profile
          </Link>
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {badges.map((b) => {
          const have = counts ? (counts[b.metric] ?? 0) : null;
          const earned = counts ? badgeEarned(b, counts) : false;
          return (
            <li key={b.name} className={`card p-4 ${earned ? "border-good/50" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{b.name}</h2>
                {earned && <span className="chip shrink-0 border-good/40 text-good">You have it</span>}
              </div>
              {b.hint && <p className="mt-1 text-sm text-muted">{b.hint}</p>}
              <p className="mt-2 text-sm">
                <span className="font-semibold">How to earn it:</span> {badgeRequirement(b)}
              </p>
              {have !== null && !earned && (
                <div className="mt-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (have / b.min) * 100)}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    You: {have.toLocaleString("en-GB")} of {b.min.toLocaleString("en-GB")}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {owner && (
        <section className="mt-12 max-w-3xl" aria-labelledby="edit-badges">
          <h2 id="edit-badges" className="text-lg font-bold">
            Edit the badges
          </h2>
          <p className="mb-4 text-sm text-muted">
            Only you (the owner) see this. Add badges, change what they&apos;re earned for or remove them. Members get or lose badges as soon as
            you save, and every change goes in the audit log.
          </p>
          <BadgeEditor initial={badges} />
        </section>
      )}
    </div>
  );
}
