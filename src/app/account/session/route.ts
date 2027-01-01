import { getWorkOS, withAuth } from "@workos-inc/authkit-nextjs";
import { z } from "zod";
import { authConfigured } from "@/lib/config";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const providerSessions = z.object({
  data: z.array(z.object({
    id: z.string().min(1),
    user_id: z.string().min(1),
    status: z.enum(["active", "expired", "revoked"]),
    expires_at: z.iso.datetime({ offset: true }),
  })).max(100),
  list_metadata: z.object({ after: z.string().nullable().optional() }),
});

export async function GET(): Promise<Response> {
  if (!authConfigured()) return new Response(null, { status: 503, headers });
  try {
    const { user, sessionId } = await withAuth();
    if (!user || !sessionId) return new Response(null, { status: 401, headers });
    // A locally valid JWT can outlive provider revocation until its next refresh.
    // Check only this authenticated person's sessions, once, within the UI timeout.
    const { data } = await getWorkOS().get<unknown>(`/user_management/users/${encodeURIComponent(user.id)}/sessions`, {
      query: { limit: 100 }, maxRetries: 0, signal: AbortSignal.timeout(6_000),
    });
    const sessions = providerSessions.parse(data);
    const current = sessions.data.find(item => item.id === sessionId);
    if (!current && sessions.list_metadata.after) return new Response(null, { status: 503, headers });
    if (!current || current.user_id !== user.id || current.status !== "active" || Date.parse(current.expires_at) <= Date.now()) return new Response(null, { status: 401, headers });
    return Response.json({ sessionId }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
