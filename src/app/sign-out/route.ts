import { signOut, withAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { authConfigured } from "@/lib/config";
import { sameAccountOrigin } from "../../lib/account-origin";
import { revokeLocalWorkerSession } from "@/lib/integrations/worker-server";

export function GET() {
  return new Response(null, { status: 303, headers: { Location: "/sign-in", "Cache-Control": "no-store" } });
}

function retry() {
  return new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign-out interrupted</title><main><h1>Sign-out could not be confirmed</h1><p>Keep this browser private until you finish signing out.</p><form method="post" action="/sign-out"><button>Retry sign-out</button></form></main></html>', {
    status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest) {
  if (!sameAccountOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
  if (!authConfigured()) return retry();
  try {
    const session = await withAuth();
    if (session.sessionId) revokeLocalWorkerSession(session.sessionId);
  } catch {
    return retry();
  }
  try {
    // Use the registered public callback origin, never a return URL from the form.
    const callback = process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI;
    await signOut({ returnTo: callback ? new URL("/sign-in?signedOut=1", callback).href : undefined });
    return retry();
  } catch (error) {
    // AuthKit calls Next's redirect(). A route handler's default 307 would replay the POST at WorkOS.
    const location = getURLFromRedirectError(error as Parameters<typeof getURLFromRedirectError>[0]);
    if (location) return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
    return retry();
  }
}
