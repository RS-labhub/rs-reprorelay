import { withAuth } from "@workos-inc/authkit-nextjs";
import { ConvexHttpClient } from "convex/browser";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { api } from "../../../../convex/_generated/api";
import { authConfigured } from "@/lib/config";

async function userClient() {
  if (!authConfigured() || !process.env.NEXT_PUBLIC_CONVEX_URL) return null;
  const { user, accessToken } = await withAuth();
  if (!user || !accessToken) return null;
  const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL);
  client.setAuth(accessToken);
  return client;
}

export async function GET() {
  const client = await userClient();
  if (!client) return Response.json({ error: "Sign-in and backend configuration required" }, { status: 401 });
  try {
    return Response.json({ teams: await client.query(api.teams.mine, {}) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Unable to read teams. Check Convex configuration and token validation." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return Response.json({ error: "Invalid origin" }, { status: 403 });
  const client = await userClient();
  if (!client) return Response.json({ error: "Sign-in and backend configuration required" }, { status: 401 });
  // Read a bounded stream before JSON parsing; Content-Length alone is not authoritative.
  const reader = request.body?.getReader();
  if (!reader) return Response.json({ error: "Body required" }, { status: 400 });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 1024) { await reader.cancel(); return Response.json({ error: "Body too large" }, { status: 413 }); }
    chunks.push(value);
  }
  let payload: unknown;
  try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).strict().safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Provide a team name (1–80 characters)" }, { status: 400 });
  try {
    return Response.json({ teamId: await client.mutation(api.teams.create, parsed.data) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Team could not be created. Check sign-in, backend configuration, and team limits." }, { status: 502 });
  }
}
