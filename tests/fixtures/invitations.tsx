import { useState } from "react";
import { ConvexError } from "convex/values";
import { createTeamLogger } from "../../src/lib/ui/convex-logger";
import type { Id } from "../../convex/_generated/dataModel";
import { AccessSettings } from "../../src/components/workspace/access-settings";
import { JoinInvitation, type InvitationPreview } from "../../src/components/workspace/join-invitation";
import type { InvitationList } from "../../src/components/workspace/team-invitations";

export function InvitationsFixture({ scenario }: { scenario: string }) {
  const [role, setRole] = useState<"owner" | "viewer">("owner");
  const [session, setSession] = useState<"ready" | "signed_out" | "unavailable">(scenario === "invitation-signed-out" ? "signed_out" : "ready");
  const [entries, setEntries] = useState<InvitationList>([]);
  const [writes, setWrites] = useState(0), [reads, setReads] = useState(0), [membershipWrites, setMembershipWrites] = useState(0);
  const [locked, setLocked] = useState(false);
  const [release, setRelease] = useState<() => void>();
  const [revision, setRevision] = useState(false);
  const [query, setQuery] = useState<"ready" | "error" | "loading">("ready");
  const teamId = "synthetic_invitation_team_0000001" as Id<"teams">;
  const [expected] = useState<InvitationPreview>(() => ({ invitationId: "synthetic_invitation_001" as Id<"invitations">, teamId, teamName: "Invitation engineering", role: "viewer", expiresAt: Date.now() + (scenario === "invitation-expiring" ? 2000 : 86400000) }));
  const wait = async () => { if (scenario.endsWith("pending")) await new Promise<void>(resolve => setRelease(() => resolve)); };
  return <>
    <p className="invitation-fixture-label" style={{ padding: 12 }}>Synthetic invitation fixture. No real authentication, memberships or vendor requests.</p>
    {scenario.startsWith("invitation-owner") ? <main style={{ maxWidth: 920, margin: "0 auto", padding: 16 }}><AccessSettings key={role} membership={{ team: { _id: teamId, name: "Invitation engineering", createdBy: "user_owner", _creationTime: 1 }, role }} currentSubject="user_owner" members={[{ _id: "synthetic_member" as Id<"memberships">, _creationTime: 1, subject: "user_owner", name: "Alex Example", email: "alex@example.test", role, teamId }]} actions={{ setMember: async () => { setMembershipWrites(count => count + 1); }, removeMember: async () => { setMembershipWrites(count => count + 1); } }} onNavigationLockChange={setLocked} invitations={query !== "ready" ? { kind: query } : { kind: "ready", entries, actions: {
      create: async input => { setWrites(count => count + 1); await wait(); if (scenario.endsWith("uncertain")) throw new Error("Synthetic raw provider detail"); const record = { invitationId: `synthetic_invitation_${entries.length + 1}` as Id<"invitations">, expiresAt: Date.now() + (input.expiryHours ?? 24) * 3600000, maxUses: input.maxUses ?? 1, joined: [], issuedBy: "user_owner", role: input.role, state: "pending" as const, createdAt: Date.now() }; setEntries(current => [...current, record]); return record; },
      removeUnused: async invitationId => { setWrites(count => count + 1); setEntries(current => current.filter(entry => entry.invitationId !== invitationId)); },
      revoke: async invitationId => { setWrites(count => count + 1); await wait(); setEntries(current => current.map(entry => entry.invitationId === invitationId ? { ...entry, state: "revoked" } : entry)); },
    } }} /></main> : <JoinInvitation session={session} accountName="Synthetic recipient" actions={{
      inspect: async () => { setReads(count => count + 1); if (scenario === "invitation-invalid") { createTeamLogger().error("[CONVEX M(invitations:inspect)] [Request ID: synthetic] Server Error\nUncaught ConvexError: INVITATION_UNAVAILABLE\n    at unavailable (../convex/invitations.ts:10:20)\n"); throw new ConvexError("INVITATION_UNAVAILABLE"); } return scenario === "invitation-already-member" ? { ...expected, alreadyMember: true } : expected; },
      accept: async () => { setWrites(count => count + 1); await wait(); if (scenario === "invitation-uncertain") throw new Error("Synthetic raw provider detail"); if (revision) throw new ConvexError("INVITATION_UNAVAILABLE"); },
    }} />}
    <aside className="invitation-fixture-controls" aria-label="Synthetic invitation controls" style={{ padding: 16 }}>
      <output aria-label="Invitation mutations">{writes}</output><output aria-label="Invitation inspections">{reads}</output><output aria-label="Membership control writes">{membershipWrites}</output><output aria-label="Invitation navigation locked">{String(locked)}</output>
      <button onClick={() => release?.()}>Resolve invitation request</button><button onClick={() => setRole("viewer")}>Demote invitation owner</button><button onClick={() => setSession("signed_out")}>Lose invitation session</button><button onClick={() => setSession("unavailable")}>Lose invitation connection</button><button onClick={() => setSession("ready")}>Restore invitation connection</button><button onClick={() => setRevision(true)}>Revoke fixture invitation</button><button onClick={() => setQuery("error")}>Fail invitation query</button><button onClick={() => setQuery("loading")}>Load invitation query</button>
    </aside>
  </>;
}
