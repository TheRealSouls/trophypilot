import { BADGES_KEY, BADGES_TAG, parseBadges } from "./badges";
import { cached } from "./cache";
import { getSetting } from "./site-settings";

/** The current badge list (the owner's, or the defaults until they save one), cached for 10 minutes. */
export function getBadges() {
  return cached("badges", async () => parseBadges(await getSetting(BADGES_KEY)), { ttlMs: 10 * 60_000, tags: [BADGES_TAG] });
}
