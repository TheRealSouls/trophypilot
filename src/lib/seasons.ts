/**
 * Seasonal touches staff switch on and off from the dashboard (Home page tab):
 * a small emblem on the logo, a strip of colour under the header and a greeting
 * on the home page. Client-safe: no database here (see getSeason in site-settings.ts).
 *
 * The choice reaches browsers with /api/me, which every page already asks for,
 * and is remembered on the device so the next page shows it before it paints
 * (SEASON in session.tsx). The look itself is CSS: html[data-season=…] in globals.css.
 */
export const SEASON_KEY = "season";
export const SEASON_TAG = "season";

export const SEASONS = {
  christmas: { label: "Christmas", greeting: "Merry Christmas from TrophyPilot" },
  halloween: { label: "Halloween", greeting: "Happy Halloween, trophy hunters" },
  easter: { label: "Easter", greeting: "Happy Easter from TrophyPilot" },
  eid: { label: "Eid", greeting: "Eid Mubarak from TrophyPilot" },
  "st-patricks": { label: "St Patrick's Day", greeting: "Happy St Patrick's Day" },
} as const;

export type Season = keyof typeof SEASONS;

export function parseSeason(value: unknown): Season | null {
  return typeof value === "string" && Object.hasOwn(SEASONS, value) ? (value as Season) : null;
}
