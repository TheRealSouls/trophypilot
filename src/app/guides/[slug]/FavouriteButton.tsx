"use client";

import { useOptimistic, useTransition } from "react";
import { toggleGuideFavourite } from "@/actions/community";
import { HeartIcon } from "@/components/icons";

/** Changes the moment it's pressed; the save happens in the background. */
export function FavouriteButton({ guideId, saved }: { guideId: string; saved: boolean }) {
  const [shown, setShown] = useOptimistic(saved);
  const [, startTransition] = useTransition();
  return (
    <form
      action={(fd) =>
        startTransition(async () => {
          setShown(!shown);
          await toggleGuideFavourite(fd);
        })
      }
    >
      <input type="hidden" name="guideId" value={guideId} />
      <button className={shown ? "btn-primary" : "btn-ghost"} aria-pressed={shown}>
        <HeartIcon size={16} filled={shown} />
        {shown ? "Saved to favourites" : "Add to favourites"}
      </button>
    </form>
  );
}
