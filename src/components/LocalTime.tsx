"use client";

import { useEffect, useState } from "react";

const fmt = (d: Date, seconds: boolean, timeZone?: string) =>
  d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    ...(timeZone ? { timeZone, timeZoneName: "short" } : {}),
  });

/**
 * A date and time in the viewer's own time zone. The server doesn't know
 * the zone, so it renders UTC (labelled) and the browser swaps in local
 * time once it loads. `seconds` shows the exact second a trophy popped,
 * which is what people look at to spot impossible unlock times.
 */
export function LocalTime({
  date,
  seconds = false,
  weekday = false,
  timeOnly = false,
  className,
}: {
  date: Date | string;
  seconds?: boolean;
  weekday?: boolean;
  /** Just the hour and minute ("21:30"), for times on the same day as one shown nearby. */
  timeOnly?: boolean;
  className?: string;
}) {
  const d = new Date(date);
  const clock = (x: Date, timeZone?: string) => x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...(timeZone ? { timeZone, timeZoneName: "short" } : {}) });
  const [text, setText] = useState(() => (timeOnly ? clock(d, "UTC") : fmt(d, seconds, "UTC")));
  const iso = d.toISOString();
  useEffect(() => {
    if (timeOnly) return setText(clock(new Date(iso)));
    const local = fmt(new Date(iso), seconds);
    setText(weekday ? `${new Date(iso).toLocaleDateString("en-GB", { weekday: "short" })} ${local}` : local);
  }, [iso, seconds, weekday, timeOnly]);
  return (
    <time dateTime={iso} className={className} suppressHydrationWarning>
      {text}
    </time>
  );
}

/** "Times are shown in your time zone: Europe/Dublin (UTC+1)". */
export function TimeZoneNote({ className }: { className?: string }) {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => {
    const name = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const offset = -new Date().getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const h = Math.floor(Math.abs(offset) / 60);
    const m = Math.abs(offset) % 60;
    setZone(`${name} (UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""})`);
  }, []);
  return (
    <p className={className} aria-live="polite">
      {zone ? `Times are shown in your time zone: ${zone}` : "Times are shown in your time zone."}
    </p>
  );
}
