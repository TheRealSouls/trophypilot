"use client";

import { useActionState, useState } from "react";
import { saveBadges } from "@/actions/staff";
import { SubmitButton } from "@/components/client";
import { FormMessage } from "@/components/ui";
import { BADGE_METRICS, MAX_BADGES, type Badge, type BadgeMetric } from "@/lib/badges";

/** The owner's badge list: add, change, reorder or remove badges, then save them all at once. */
export function BadgeEditor({ initial }: { initial: Badge[] }) {
  const [state, action, pending] = useActionState(saveBadges, null);
  const [rows, setRows] = useState(initial.map((b, i) => ({ ...b, key: i })));
  const [nextKey, setNextKey] = useState(initial.length);
  const set = (key: number, patch: Partial<Badge>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setRows((r) => {
      const out = [...r];
      const [x] = out.splice(i, 1);
      out.splice(i + by, 0, x);
      return out;
    });

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="badges" value={JSON.stringify(rows.map(({ key: _key, ...b }) => b))} />
      <ol className="space-y-3">
        {rows.map((b, i) => (
          <li key={b.key} className="rounded-lg border border-line p-4">
            <fieldset className="grid gap-3 sm:grid-cols-[1fr_1.4fr]">
              <legend className="sr-only">Badge {i + 1}</legend>
              <div>
                <label htmlFor={`b-name-${b.key}`} className="label">
                  Name
                </label>
                <input id={`b-name-${b.key}`} className="input" value={b.name} maxLength={40} required onChange={(e) => set(b.key, { name: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`b-hint-${b.key}`} className="label">
                  Description (optional)
                </label>
                <input
                  id={`b-hint-${b.key}`}
                  className="input"
                  value={b.hint}
                  maxLength={140}
                  placeholder="Shown with the badge"
                  onChange={(e) => set(b.key, { hint: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-[1fr_7rem] gap-3 sm:col-span-2">
                <div>
                  <label htmlFor={`b-metric-${b.key}`} className="label">
                    Earned for
                  </label>
                  <select id={`b-metric-${b.key}`} className="input" value={b.metric} onChange={(e) => set(b.key, { metric: e.target.value as BadgeMetric })}>
                    {Object.entries(BADGE_METRICS).map(([k, m]) => (
                      <option key={k} value={k}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`b-min-${b.key}`} className="label">
                    How many
                  </label>
                  <input
                    id={`b-min-${b.key}`}
                    type="number"
                    min={1}
                    max={1_000_000}
                    className="input"
                    value={b.min}
                    onChange={(e) => set(b.key, { min: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
                  />
                </div>
              </div>
            </fieldset>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <button type="button" className="btn-ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${b.name || "this badge"} up`}>
                Up
              </button>
              <button type="button" className="btn-ghost" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${b.name || "this badge"} down`}>
                Down
              </button>
              <button type="button" className="btn-ghost text-bad" onClick={() => setRows((r) => r.filter((x) => x.key !== b.key))}>
                Remove
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-ghost"
          disabled={rows.length >= MAX_BADGES}
          onClick={() => {
            setRows((r) => [...r, { key: nextKey, name: "", hint: "", metric: "posts", min: 10 }]);
            setNextKey((k) => k + 1);
          }}
        >
          Add a badge
        </button>
        <SubmitButton className="btn-primary" pending={pending}>
          Save badges
        </SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
