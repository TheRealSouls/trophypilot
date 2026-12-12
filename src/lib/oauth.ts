import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { SITE } from "./site";

/**
 * Signing in with Google or Discord (OAuth 2.0, authorization code flow), written out by hand: two
 * redirects and two server-side requests per sign-in, no extra library and nothing to pay for.
 *
 * Each provider is switched on by setting its client id and secret (see .env.example). The address it
 * sends people back to is SITE.url + /api/auth/<provider>/callback, which must match the one registered
 * with the provider exactly.
 */

export type Provider = "google" | "discord";
export const PROVIDER_IDS: Provider[] = ["google", "discord"];
export const PROVIDER_NAMES: Record<Provider, string> = { google: "Google", discord: "Discord" };
/** As stored in OAuthAccount.provider. */
export const dbProvider = (p: Provider) => p.toUpperCase();

const CONFIG = {
  google: {
    id: () => process.env.GOOGLE_CLIENT_ID,
    secret: () => process.env.GOOGLE_CLIENT_SECRET,
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    profile: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid email profile",
  },
  discord: {
    id: () => process.env.DISCORD_CLIENT_ID,
    secret: () => process.env.DISCORD_CLIENT_SECRET,
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/oauth2/token",
    profile: "https://discord.com/api/users/@me",
    scope: "identify email",
  },
} as const;

export const isProvider = (p: string): p is Provider => p === "google" || p === "discord";
export const providerEnabled = (p: Provider) => !!(CONFIG[p].id() && CONFIG[p].secret());
export const enabledProviders = () => PROVIDER_IDS.filter(providerEnabled);

const callbackUrl = (p: Provider) => `${SITE.url.replace(/\/+$/, "")}/api/auth/${p}/callback`;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ chars)");
  return new TextEncoder().encode(s);
}
const cookieOptions = (maxAge: number) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge });

// ─── The trip to the provider and back ───────────────────────────────────────

const STATE_COOKIE = "trophypilot_oauth";
const STATE_SECONDS = 10 * 60;
const b64url = (b: Buffer) => b.toString("base64url");

/** Where to send the browser to start signing in, remembering (in a signed cookie) what it was for. */
export async function startOAuth(p: Provider, opts: { next: string | null; link: boolean }) {
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(32));
  const token = await new SignJWT({ p, state, verifier, next: opts.next ?? "", link: opts.link })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${STATE_SECONDS}s`)
    .sign(secret());
  (await cookies()).set(STATE_COOKIE, token, cookieOptions(STATE_SECONDS));

  const c = CONFIG[p];
  const url = new URL(c.authorize);
  url.searchParams.set("client_id", c.id()!);
  url.searchParams.set("redirect_uri", callbackUrl(p));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", c.scope);
  url.searchParams.set("state", state);
  if (p === "google") {
    url.searchParams.set("code_challenge", b64url(createHash("sha256").update(verifier).digest()));
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("prompt", "select_account");
  } else {
    url.searchParams.set("prompt", "none");
  }
  return url.toString();
}

export type OAuthProfile = {
  provider: Provider;
  providerId: string;
  /** Lower-case; only set when the provider says the address is verified. */
  email: string | null;
  /** For suggesting a username. */
  name: string;
  /** What Settings shows: the email, or the Discord name. */
  label: string;
};

/**
 * Checks the provider's answer against the cookie, swaps the code for a token and reads who signed in.
 * Returns null for anything wrong (stale, tampered, cancelled, provider error); the caller shows one message.
 */
export async function finishOAuth(p: Provider, params: URLSearchParams): Promise<{ profile: OAuthProfile; next: string | null; link: boolean } | null> {
  const jar = await cookies();
  const raw = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);
  if (!raw) return null;
  let saved: { p?: unknown; state?: unknown; verifier?: unknown; next?: unknown; link?: unknown };
  try {
    saved = (await jwtVerify(raw, secret())).payload as typeof saved;
  } catch {
    return null;
  }
  const code = params.get("code");
  if (saved.p !== p || !code || typeof saved.state !== "string" || saved.state !== params.get("state")) return null;

  const c = CONFIG[p];
  const body = new URLSearchParams({
    client_id: c.id()!,
    client_secret: c.secret()!,
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(p),
  });
  if (p === "google" && typeof saved.verifier === "string") body.set("code_verifier", saved.verifier);

  try {
    const tokenRes = await fetch(c.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenRes.ok) {
      console.error(`[oauth] ${p} token exchange failed`, tokenRes.status, (await tokenRes.text()).slice(0, 300));
      return null;
    }
    const { access_token } = (await tokenRes.json()) as { access_token?: string };
    if (!access_token) return null;
    const profileRes = await fetch(c.profile, { headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(10_000) });
    if (!profileRes.ok) {
      console.error(`[oauth] ${p} profile request failed`, profileRes.status);
      return null;
    }
    const profile = p === "google" ? readGoogle(await profileRes.json()) : readDiscord(await profileRes.json());
    if (!profile) return null;
    const next = typeof saved.next === "string" && saved.next.startsWith("/") && !saved.next.startsWith("//") ? saved.next : null;
    return { profile, next, link: saved.link === true };
  } catch (err) {
    console.error(`[oauth] ${p} sign-in failed`, err);
    return null;
  }
}

function readGoogle(j: { sub?: string; email?: string; email_verified?: boolean; name?: string; given_name?: string }): OAuthProfile | null {
  if (!j.sub) return null;
  const email = j.email && j.email_verified ? j.email.toLowerCase() : null;
  return { provider: "google", providerId: j.sub, email, name: j.given_name || j.name || (email ?? "").split("@")[0], label: j.email ?? j.name ?? "Google account" };
}

function readDiscord(j: { id?: string; username?: string; global_name?: string | null; email?: string | null; verified?: boolean }): OAuthProfile | null {
  if (!j.id) return null;
  const email = j.email && j.verified ? j.email.toLowerCase() : null;
  return { provider: "discord", providerId: j.id, email, name: j.username || j.global_name || "", label: j.username ? `@${j.username}` : "Discord account" };
}

// ─── New members: a short stop to pick a username ────────────────────────────

const SIGNUP_COOKIE = "trophypilot_oauth_signup";
const SIGNUP_SECONDS = 30 * 60;

/** Holds who signed in while they pick a username and accept the terms on /register/finish. */
export async function startOAuthSignup(profile: OAuthProfile) {
  const token = await new SignJWT({ ...profile }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${SIGNUP_SECONDS}s`).sign(secret());
  (await cookies()).set(SIGNUP_COOKIE, token, cookieOptions(SIGNUP_SECONDS));
}

export async function pendingOAuthSignup(): Promise<OAuthProfile | null> {
  const raw = (await cookies()).get(SIGNUP_COOKIE)?.value;
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, secret());
    const { provider, providerId, email, name, label } = payload as Partial<OAuthProfile>;
    if (!provider || !isProvider(provider) || typeof providerId !== "string" || typeof email !== "string") return null;
    return { provider, providerId, email, name: typeof name === "string" ? name : "", label: typeof label === "string" ? label : "" };
  } catch {
    return null;
  }
}

export async function endOAuthSignup() {
  (await cookies()).delete(SIGNUP_COOKIE);
}

/** A username in the site's format (3 to 20 of a-z, 0-9, _) made from the name the provider gave. */
export function usernameFrom(name: string) {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_{2,}/g, "_")
    .slice(0, 20);
  return base.length >= 3 ? base : `${base || "hunter"}${Math.floor(100 + Math.random() * 900)}`.slice(0, 20);
}
