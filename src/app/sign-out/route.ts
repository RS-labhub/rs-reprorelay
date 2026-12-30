import { signOut, withAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { authConfigured } from "@/lib/config";
import { revokeLocalWorkerSession } from "@/lib/integrations/worker-server";

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return Response.json({ error: "Invalid origin" }, { status: 403 });
  if (!authConfigured()) return Response.json({ error: "WorkOS setup required." }, { status: 503 });
  try {
    const session = await withAuth();
    if (session.sessionId) revokeLocalWorkerSession(session.sessionId);
  } catch {
    return Response.json({ error: "Unable to invalidate local worker access. Retry sign-out locally." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  await signOut();
}
