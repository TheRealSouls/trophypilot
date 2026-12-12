import { faDiscord, faTwitch, faYoutube } from "@fortawesome/free-brands-svg-icons";

/**
 * Brand icons from Font Awesome Free (https://fontawesome.com, icons CC BY 4.0), drawn as inline SVG.
 * Only these shapes are bundled into the page: no Font Awesome script, font or kit request, so no
 * extra downloads and no kit page-view limits.
 */
const ICONS = { youtube: faYoutube, twitch: faTwitch, discord: faDiscord } as const;

export type Brand = keyof typeof ICONS;

export function BrandIcon({ brand, className = "h-3.5 w-3.5" }: { brand: Brand; className?: string }) {
  const [width, height, , , path] = ICONS[brand].icon;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className} fill="currentColor" aria-hidden focusable="false">
      <path d={Array.isArray(path) ? path.join(" ") : path} />
    </svg>
  );
}

/** Google's four-colour "G", which its sign-in button guidelines ask for (a one-colour G isn't allowed). */
export function GoogleG({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
