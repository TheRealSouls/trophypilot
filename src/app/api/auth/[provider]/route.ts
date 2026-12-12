import { notFound, redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/auth";
import { isProvider, providerEnabled, startOAuth } from "@/lib/oauth";

export const dynamic = "force-dynamic";

/**
 * "Continue with Google / Discord": sends the browser to the provider. With ?link=1 (from Settings) the
 * account is connected to the member who is signed in instead of signing someone in.
 */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isProvider(provider) || !providerEnabled(provider)) notFound();
  const url = new URL(req.url);
  const link = url.searchParams.get("link") === "1";
  if (link && !(await getSessionUserId())) redirect("/login?next=/settings%23sign-in");
  const next = url.searchParams.get("next");
  redirect(await startOAuth(provider, { next: next && next.startsWith("/") && !next.startsWith("//") ? next : null, link }));
}
