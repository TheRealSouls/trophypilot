import clsx from "clsx";

const R = 56;
const rad = (deg: number) => (deg * Math.PI) / 180;
const MERIDIANS = 6;
// Players dotted around the world: latitude and where on the turn each starts.
const PLAYERS = [
  { lat: 22, phase: 25 },
  { lat: -34, phase: 300 },
  { lat: 48, phase: 70 },
  { lat: -8, phase: 200 },
];

/**
 * A slowly turning wireframe globe: players around the world, for the sessions page.
 * Pure SVG and CSS (see .globe in globals.css). It stands still for anyone who prefers less motion.
 */
export function Globe({ className }: { className?: string }) {
  return (
    <svg viewBox="-64 -64 128 128" aria-hidden focusable="false" className={clsx("globe", className)}>
      <g transform="rotate(-18)">
        <circle r={R} className="globe-sea" />
        {[-60, -30, 0, 30, 60].map((lat) => {
          const y = -R * Math.sin(rad(lat));
          const half = R * Math.cos(rad(lat));
          return <line key={lat} x1={-half} x2={half} y1={y} y2={y} className="globe-line" />;
        })}
        {Array.from({ length: MERIDIANS }, (_, i) => (
          <ellipse
            key={i}
            rx={R}
            ry={R}
            className="globe-line globe-meridian"
            style={{ animationDelay: `calc(var(--globe-turn) * ${-i / MERIDIANS})`, ["--s" as string]: Math.abs(Math.sin(rad((i * 180) / MERIDIANS))).toFixed(3) }}
          />
        ))}
        {PLAYERS.map((p) => (
          <circle
            key={p.lat}
            cy={-R * Math.sin(rad(p.lat))}
            r={2.6}
            className="globe-player"
            style={{
              animationDelay: `calc(var(--globe-turn) * ${(-2 * p.phase) / 360})`,
              ["--a" as string]: (R * Math.cos(rad(p.lat))).toFixed(1),
              ["--x" as string]: Math.sin(rad(p.phase)).toFixed(3),
              ["--o" as string]: Math.cos(rad(p.phase)) > 0.1 ? 1 : 0,
            }}
          />
        ))}
        <circle r={R} className="globe-rim" />
      </g>
    </svg>
  );
}
