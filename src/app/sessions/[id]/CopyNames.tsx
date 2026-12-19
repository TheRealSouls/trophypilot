"use client";

import { useState } from "react";

/** Copies the players' PSN names, one per line, for sending party invites. */
export function CopyNames({ names }: { names: string[] }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost"
      onClick={() =>
        navigator.clipboard.writeText(names.join("\n")).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        })
      }
    >
      <span aria-live="polite">{done ? "Copied" : "Copy PSN names"}</span>
    </button>
  );
}
