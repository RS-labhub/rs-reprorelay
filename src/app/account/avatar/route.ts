import { getWorkOS, withAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { readAccountForm } from "../../../lib/account-challenge";
import { sameAccountOrigin } from "../../../lib/account-origin";
import { authConfigured } from "../../../lib/config";
import { avatarChoiceSchema, avatarMetadataKey, avatarNames, storedAvatar } from "../../../lib/domain/avatar";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const failure = (status: number) => Response.json({ error: "Your picture could not be confirmed. Reload to check your account." }, { status, headers });

export async function GET(): Promise<Response> {
  if (!authConfigured()) return failure(503);
  try {
    const { user, sessionId } = await withAuth();
    if (!user || !sessionId) return failure(401);
    const profile = await getWorkOS().userManagement.getUser(user.id);
    if (profile.id !== user.id) return failure(403);
    return Response.json({ choice: storedAvatar(profile.metadata, profile), names: avatarNames(profile), sessionId }, { headers });
  } catch { return failure(503); }
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!authConfigured()) return failure(503);
  if (!sameAccountOrigin(request)) return failure(403);
  try {
    const { user, sessionId } = await withAuth();
    if (!user || !sessionId) return failure(401);
    if (request.headers.get("x-account-session") !== sessionId) return failure(409);
    let input: unknown;
    try { input = Object.fromEntries(await readAccountForm(request)); }
    catch { return failure(400); }
    const result = avatarChoiceSchema.safeParse(input);
    if (!result.success) return failure(400);
    const workos = getWorkOS().userManagement;
    const profile = await workos.getUser(user.id);
    if (profile.id !== user.id) return failure(403);
    const saved = await workos.updateUser({ userId: user.id, metadata: { ...profile.metadata, [avatarMetadataKey]: JSON.stringify(result.data) } });
    if (saved.id !== user.id) return failure(503);
    return Response.json({ choice: result.data, sessionId }, { headers });
  } catch { return failure(503); }
}
