/**
 * Small seasonal emblems that sit on the corner of the header logo. All of them
 * are in the page and hidden; html[data-season=…] shows the one switched on
 * (globals.css), so pages stay cacheable and nothing flashes. Each shape has a
 * white outline drawn first, so it stands out from the red tile.
 */
export function SeasonMarks() {
  return (
    <>
      {/* A Santa hat over the top-left corner. */}
      <svg viewBox="0 0 24 20" width="24" height="20" className="season-mark season-mark-christmas -left-2.5 -top-3 -rotate-[18deg]" aria-hidden>
        <path d="M3 14C5 7 11 2 17 4l2.5 6-4-2.2c-2 1.6-2.4 3.7-2 6.2z" fill="#d62839" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
        <rect x="1.5" y="12.5" width="14" height="4.5" rx="2.25" fill="#fff" stroke="#d9dde3" strokeWidth=".8" />
        <circle cx="20" cy="10.5" r="2.6" fill="#fff" stroke="#d9dde3" strokeWidth=".8" />
      </svg>

      {/* A pumpkin on the bottom-right corner. */}
      <svg viewBox="0 0 22 20" width="20" height="18" className="season-mark season-mark-halloween -bottom-1.5 -right-2" aria-hidden>
        <path d="M11 5.5c0-2 1-3.5 3-4" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M11 5.5c0-2 1-3.5 3-4" fill="none" stroke="#3f7d20" strokeWidth="1.8" strokeLinecap="round" />
        <ellipse cx="11" cy="12.5" rx="9.5" ry="6.8" fill="#fff" />
        <ellipse cx="11" cy="12.5" rx="8.3" ry="5.8" fill="#f28c28" />
        <path d="M11 6.9v11.2M7 7.5c-2 3-2 7 0 10M15 7.5c2 3 2 7 0 10" fill="none" stroke="#c4621a" strokeWidth="1" />
      </svg>

      {/* A painted egg on the bottom-right corner. */}
      <svg viewBox="0 0 18 22" width="16" height="20" className="season-mark season-mark-easter -bottom-2 -right-1.5" aria-hidden>
        <defs>
          <clipPath id="tp-season-egg">
            <path d="M9 2C4.5 2 2.2 9.5 2.2 13.6a6.8 6.8 0 0 0 13.6 0C15.8 9.5 13.5 2 9 2z" />
          </clipPath>
        </defs>
        <path d="M9 2C4.5 2 2.2 9.5 2.2 13.6a6.8 6.8 0 0 0 13.6 0C15.8 9.5 13.5 2 9 2z" fill="#fde68a" stroke="#fff" strokeWidth="2.4" />
        <g clipPath="url(#tp-season-egg)">
          <path d="M0 11.5l2.25-2 2.25 2 2.25-2 2.25 2 2.25-2 2.25 2 2.25-2 2.25 2" fill="none" stroke="#ec4899" strokeWidth="1.5" />
          <circle cx="6" cy="16" r="1.1" fill="#3b82f6" />
          <circle cx="9.5" cy="17.2" r="1.1" fill="#3b82f6" />
          <circle cx="13" cy="16" r="1.1" fill="#3b82f6" />
        </g>
      </svg>

      {/* A crescent and star over the top-right corner. */}
      <svg viewBox="0 0 22 22" width="20" height="20" className="season-mark season-mark-eid -right-2.5 -top-2.5" aria-hidden>
        <path d="M12.5 2.2a8.6 8.6 0 1 0 7.3 13.2 7 7 0 1 1-7.3-13.2z" fill="#d4a72c" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M15.6 6.4l.8 1.7 1.9.2-1.4 1.3.4 1.9-1.7-1-1.7 1 .4-1.9-1.4-1.3 1.9-.2z" fill="#d4a72c" stroke="#fff" strokeWidth=".9" strokeLinejoin="round" />
      </svg>

      {/* A shamrock on the bottom-right corner. */}
      <svg viewBox="0 0 22 22" width="20" height="20" className="season-mark season-mark-st-patricks -bottom-2 -right-2" aria-hidden>
        <path d="M11 11.5c1 4 .4 6.8-1.6 9" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" />
        <path d="M11 11.5c1 4 .4 6.8-1.6 9" fill="none" stroke="#0f7a47" strokeWidth="1.8" strokeLinecap="round" />
        <g fill="#fff">
          <circle cx="11" cy="6.2" r="5.2" />
          <circle cx="6" cy="11.6" r="5.2" />
          <circle cx="16" cy="11.6" r="5.2" />
        </g>
        <g fill="#169b62">
          <circle cx="11" cy="6.2" r="4" />
          <circle cx="6" cy="11.6" r="4" />
          <circle cx="16" cy="11.6" r="4" />
        </g>
      </svg>
    </>
  );
}
