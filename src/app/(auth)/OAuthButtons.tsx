import { BrandIcon, GoogleG } from "@/components/BrandIcon";
import { enabledProviders, PROVIDER_NAMES, type Provider } from "@/lib/oauth";

/** What the callback's ?oauth= codes mean, on the log-in page and in Settings. */
export const OAUTH_MESSAGES: Record<string, string> = {
  failed: "Signing in with that account didn't work. Try again, or use your email and password.",
  rate: "Too many sign-in attempts from your network. Wait a few minutes and try again.",
  "no-email": "That account has no confirmed email address. Confirm one with Google or Discord first, or sign up with your email.",
  exists:
    "There's already an account with that email. Log in with your password, then connect Google or Discord in Settings under Sign-in methods.",
  taken: "That account is already connected to a different TrophyPilot account.",
  already: "That account is already connected to yours.",
  replace: "You already have an account of that kind connected. Disconnect it first, then connect the new one.",
  demo: "The shared demo account can't connect other sign-ins.",
};

/** "Continue with Google / Discord" buttons, for the providers that are set up. Renders nothing otherwise. */
export function OAuthButtons({ next, verb = "Continue" }: { next?: string; verb?: string }) {
  const providers = enabledProviders();
  if (!providers.length) return null;
  const href = (p: Provider) => `/api/auth/${p}${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div className="mb-6">
      <div className="grid gap-2.5">
        {providers.map((p) => (
          // Plain links: these leave the site, so there's nothing for the client router to prefetch.
          <a key={p} href={href(p)} className="btn-ghost w-full justify-center gap-2.5 py-2.5">
            {p === "google" ? <GoogleG /> : <BrandIcon brand="discord" className="h-[18px] w-[18px] text-[#5865F2]" />}
            {verb} with {PROVIDER_NAMES[p]}
          </a>
        ))}
      </div>
      <p className="mt-6 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" aria-hidden />
        or with your email
        <span className="h-px flex-1 bg-line" aria-hidden />
      </p>
    </div>
  );
}
