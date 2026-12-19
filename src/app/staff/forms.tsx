"use client";

import { useActionState, useEffect, useState } from "react";
import { deleteMemberAccount, queuePsnPlayers, saveHomeBackground, saveSeason, suspendMember, warnMember } from "@/actions/staff";
import { SEASONS, type Season } from "@/lib/seasons";
import { uploadPicture } from "@/lib/shrink-image";
import { SubmitButton } from "@/components/client";
import { FormMessage } from "@/components/ui";

export function WarnForm({ userId, username }: { userId: string; username: string }) {
  const [state, action] = useActionState(warnMember, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      <label className="label" htmlFor={`warn-${userId}`}>
        Warn {username}
      </label>
      <textarea id={`warn-${userId}`} name="message" rows={2} maxLength={1000} required className="input" placeholder="What they did and what to change" />
      <SubmitButton className="btn-ghost px-3 py-1.5 text-xs">Send warning</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function SuspendForm({ userId, username, maxDays }: { userId: string; username: string; maxDays: number }) {
  const [state, action] = useActionState(suspendMember, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      <span className="label">Suspend {username}</span>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`days-${userId}`}>
          Days
        </label>
        <select id={`days-${userId}`} name="days" defaultValue="1" className="input w-auto py-1.5">
          {[1, 3, 7, 14, 30, 90, 365]
            .filter((d) => d <= maxDays)
            .map((d) => (
              <option key={d} value={d}>
                {d} day{d === 1 ? "" : "s"}
              </option>
            ))}
        </select>
        <label className="sr-only" htmlFor={`reason-${userId}`}>
          Reason
        </label>
        <input id={`reason-${userId}`} name="reason" required maxLength={500} placeholder="Reason, shown to the member" className="input min-w-48 flex-1 py-1.5" />
      </div>
      <SubmitButton className="btn-danger px-3 py-1.5 text-xs">Suspend</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteAccountForm({ userId, username }: { userId: string; username: string }) {
  const [state, action] = useActionState(deleteMemberAccount, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="userId" value={userId} />
      <label className="label text-bad" htmlFor={`del-${userId}`}>
        Delete {username}&apos;s account for good (owner only)
      </label>
      <p className="text-xs text-muted">Everything they posted goes with it. This can&apos;t be undone. Type their username to confirm.</p>
      <div className="flex flex-wrap gap-2">
        <input id={`del-${userId}`} name="confirm" autoComplete="off" placeholder={username} className="input w-48 py-1.5" />
        <SubmitButton className="btn-danger px-3 py-1.5 text-xs">Delete account</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** The home page picture for an occasion: an https address, or an upload when uploads are switched on. */
export function HomeBackgroundForm({ url }: { url: string | null }) {
  const [state, action] = useActionState(saveHomeBackground, null);
  const [value, setValue] = useState(url ?? "");
  const [canUpload, setCanUpload] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => setCanUpload(document.body.dataset.uploads === "1"), []);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="home-bg" className="label">
          Picture address
        </label>
        <input id="home-bg" name="url" value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://…" className="input" />
        <p className="mt-1 text-xs text-muted">
          A wide picture works best (about 1600 by 900). It sits on the right of the home page and fades into it, so the headline stays readable. Leave it
          empty to show the game covers again.
        </p>
      </div>
      {canUpload && (
        <label className="btn-ghost cursor-pointer">
          Upload a picture
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setNote("Uploading…");
              try {
                setValue(await uploadPicture(file));
                setNote("Uploaded. Press Save to use it.");
              } catch (err) {
                setNote(err instanceof Error ? err.message : "The upload didn't work.");
              }
            }}
          />
        </label>
      )}
      {note && (
        <p className="text-xs text-muted" aria-live="polite">
          {note}
        </p>
      )}
      {/^https:\/\//.test(value) && (
        <div className="overflow-hidden rounded-lg border border-line">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Preview of the home page picture" referrerPolicy="no-referrer" className="aspect-[16/7] w-full object-cover" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <SubmitButton>Save</SubmitButton>
        {url && (
          <button type="submit" name="clear" value="1" className="btn-ghost">
            Back to the game covers
          </button>
        )}
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Paste (or load from a .txt file) PSN Online IDs to add to the boards, one per line. */
export function ImportPlayersForm() {
  const [state, action] = useActionState(queuePsnPlayers, null);
  const [names, setNames] = useState("");
  // Empty the box once the names are queued.
  useEffect(() => {
    if (state?.ok) setNames("");
  }, [state]);
  const count = names.split(/[\s,;]+/).filter(Boolean).length;
  return (
    <form action={action} className="space-y-3">
      <div>
        <label htmlFor="import-names" className="label">
          PSN Online IDs
        </label>
        <textarea
          id="import-names"
          name="names"
          rows={10}
          value={names}
          onChange={(e) => setNames(e.target.value)}
          placeholder="One PSN Online ID per line"
          className="input font-mono text-sm"
          aria-describedby="import-names-count"
        />
        <p id="import-names-count" className="mt-1 text-xs text-muted">
          {count} name{count === 1 ? "" : "s"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn-ghost cursor-pointer">
          Load a .txt file
          <input
            type="file"
            accept=".txt,text/plain"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) setNames(await file.text());
            }}
          />
        </label>
        <SubmitButton className="btn-primary" pendingText="Queueing…">
          Queue players
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Switches a seasonal theme on or off for everyone (src/lib/seasons.ts). */
export function SeasonForm({ season }: { season: Season | null }) {
  const [state, action] = useActionState(saveSeason, null);
  const options: [string, string, string][] = [
    ["", "Off", "The usual look."],
    ...Object.entries(SEASONS).map(([k, v]) => [k, v.label, `Home page greeting: "${v.greeting}"`] as [string, string, string]),
  ];
  return (
    <form action={action} className="space-y-4">
      <fieldset>
        <legend className="label">Theme</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {options.map(([k, label, hint]) => (
            <label key={k || "off"} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-accent has-[:checked]:bg-accent/5">
              <input type="radio" name="season" value={k} defaultChecked={(season ?? "") === k} className="mt-1 accent-[var(--color-accent)]" />
              <span>
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <SubmitButton>Save</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
