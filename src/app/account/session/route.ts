import { withAuth } from "@workos-inc/authkit-nextjs";
import { authConfigured } from "@/lib/config";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export async function GET(): Promise<Response> {
  if (!authConfigured()) return new Response(null, { status: 503, headers });
  try {
    const { user, sessionId } = await withAuth();
    if (!user || !sessionId) return new Response(null, { status: 401, headers });
    return Response.json({ sessionId }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
