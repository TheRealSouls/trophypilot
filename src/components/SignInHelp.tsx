export const HELP_EMAIL = "contact@trophypilot.com";

/** Where to go when signing in, signing up or the authenticator app gets stuck. */
export function SignInHelp({ lead = "Trouble signing in or with your authenticator app?", className = "" }: { lead?: string; className?: string }) {
  return (
    <p className={`text-sm text-muted ${className}`}>
      {lead} Email{" "}
      <a href={`mailto:${HELP_EMAIL}`} className="link">
        {HELP_EMAIL}
      </a>{" "}
      and we&apos;ll help you get back in.
    </p>
  );
}
