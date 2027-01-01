import { getWorkOS, withAuth } from "@workos-inc/authkit-nextjs";
import { ConvexHttpClient } from "convex/browser";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { sameAccountOrigin } from "../../../../lib/account-origin";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";

const id = z.string().regex(/^[a-zA-Z0-9_]{1,128}$/);
const headers = { "Cache-Control": "private, no-store" };
const unavailable = (status = 403) => Response.json({ error: "Profile unavailable" }, { status, headers });

// A manually entered WorkOS ID alone must never enable a directory lookup.
async function confirmedSubject(client: ConvexHttpClient, teamId: Id<"teams">, membershipId: string, actor: string, nameOnly: boolean): Promise<string | null> {
  const roster = await client.query(api.teams.members, { teamId });
  if (!roster.some(row => row.teamId === teamId && row.subject === actor && (nameOnly || row.role === "owner"))) return null;
  const member = roster.find(row => row.teamId === teamId && row._id === membershipId);
  if (!member || !/^user_[a-zA-Z0-9]{1,128}$/.test(member.subject)) return null;
  // These fields come from an authenticated join or the member's own identity.
  if (member.subject === actor || member.profileConfirmed || member.joinedVia || member.name || member.email) return member.subject;
  const teams = await client.query(api.teams.mine, {});
  if (teams.some(({ team }) => team?._id === teamId && team.createdBy === member.subject)) return member.subject;
  // Older invitees have no join reference. Keep the fallback for those deployments.
  const events = await client.query(api.teams.events, { teamId });
  // Compare Convex insert order. The mutation's Date.now() can precede the commit.
  const accepted = events.some(event => event.teamId === teamId && event.actor === member.subject &&
    event._creationTime >= member._creationTime && event.kind !== "membership.left");
  if (accepted) return member.subject;
  if (member.invitedBy) return null;
  const legacyJoin = await client.query(api.teams.hasLegacyJoin, { teamId, membershipId: member._id });
  return legacyJoin === true ? member.subject : null;
}

export async function POST(request: NextRequest): Promise<Response> {
  const team = id.safeParse(request.headers.get("x-team-id"));
  const member = id.safeParse(request.headers.get("x-membership-id"));
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!sameAccountOrigin(request) || !team.success || !member.success || !url) return unavailable();
  try {
    const { user, accessToken } = await withAuth();
    if (!user || !accessToken) return unavailable();
    const teamId = team.data as Id<"teams">;
    const client = new ConvexHttpClient(url, { auth: accessToken, logger: false });
    const nameOnly = request.headers.get("x-profile-scope") === "name";
    const subject = await confirmedSubject(client, teamId, member.data, user.id, nameOnly);
    if (!subject) return unavailable();
    const profile = await getWorkOS().userManagement.getUser(subject).catch(() => null);
    if (!profile) return unavailable(502);
    if (profile.id !== subject || await confirmedSubject(client, teamId, member.data, user.id, nameOnly) !== subject) return unavailable();
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim().slice(0, 120);
    const email = !nameOnly && profile.emailVerified === true ? z.string().email().max(254).safeParse(profile.email) : null;
    return Response.json({ membershipId: member.data, name: name && !name.includes("@") ? name : undefined, email: email?.success ? email.data : undefined }, { headers });
  } catch { return unavailable(503); }
}
