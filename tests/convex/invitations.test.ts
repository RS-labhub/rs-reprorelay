/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import * as auth from "../../convex/lib/auth";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");
const token = "a".repeat(64);
async function digest(value = token) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, "0")).join(""); }
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Invitation fixture" });
  const recipient = t.withIdentity({ subject: "user_recipient" });
  const issue = async () => owner.mutation(api.invitations.create, { teamId, tokenHash: await digest(), role: "viewer", grantReviewed: true });
  return { t, owner, recipient, teamId, issue };
}

describe("owner-controlled invitation contracts", () => {
  it("lets only the signed-in direct member confirm their own current profile without optional claims", async () => {
    const { t, owner, recipient, teamId } = await setup();
    const subject = "user_recipient";
    const grant = () => owner.mutation(api.teams.setMember, { teamId, subject, role: "developer" });
    await grant();
    const row = async () => (await owner.query(api.teams.members, { teamId })).find(member => member.subject === subject)!;
    const args = { teamId, membershipId: (await row())._id };
    await expect(t.mutation(api.teams.confirmProfile, args)).rejects.toThrow();
    await expect(owner.mutation(api.teams.confirmProfile, args)).rejects.toThrow("FORBIDDEN");
    expect((await row()).profileConfirmed).toBeUndefined();
    await recipient.mutation(api.teams.confirmProfile, args);
    await recipient.mutation(api.teams.confirmProfile, args);
    expect((await row()).profileConfirmed).toBe(true);
    expect((await owner.query(api.teams.events, { teamId })).filter(e => e.kind === "membership.profile_confirmed")).toHaveLength(1);
    await owner.mutation(api.teams.removeMember, { teamId, subject });
    await grant();
    await expect(recipient.mutation(api.teams.confirmProfile, args)).rejects.toThrow("FORBIDDEN");
    expect((await row()).profileConfirmed).toBeUndefined();
  });
  it("binds legacy profile confirmation to the current membership and its team's accepted invitation", async () => {
    const { t, owner, recipient, teamId, issue } = await setup();
    await issue();
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    await recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true });
    const member = (await owner.query(api.teams.members, { teamId })).find(row => row.subject === "user_recipient")!;
    const args = { teamId, membershipId: member._id };
    const other = await owner.mutation(api.teams.create, { name: "Another team" });
    await expect(t.query(api.teams.hasLegacyJoin, args)).rejects.toThrow();
    await expect(t.withIdentity({ subject: "user_outside" }).query(api.teams.hasLegacyJoin, args)).rejects.toThrow();
    expect(await owner.query(api.teams.hasLegacyJoin, { ...args, teamId: other })).toBe(false);
    await t.run(async ctx => {
      await ctx.db.patch("memberships", member._id, { invitedBy: undefined, joinedVia: undefined });
      await ctx.db.patch("invitations", expected.invitationId, { closedAt: 1 });
      for (let i = 0; i < 101; i++) await auth.audit(ctx, teamId, "user_owner", "membership.changed", member.subject);
    });
    expect(await owner.query(api.teams.hasLegacyJoin, args)).toBe(true);
    await owner.mutation(api.teams.removeMember, { teamId, subject: member.subject });
    expect(await owner.query(api.teams.hasLegacyJoin, args)).toBe(false);
    const replacement = await t.run(ctx => ctx.db.insert("memberships", { teamId, subject: member.subject, role: "viewer" }));
    expect(await owner.query(api.teams.hasLegacyJoin, { teamId, membershipId: replacement })).toBe(false);
  });
  it("refreshes only the signed-in membership and drops email without verified claims", async () => {
    const { t, owner, teamId } = await setup();
    const subject = "user_existing";
    await owner.mutation(api.teams.setMember, { teamId, subject, role: "viewer" });
    const email = "profile@example.test";
    const viewer = t.withIdentity({ subject, givenName: "Jordan", familyName: "Example", email, emailVerified: true });
    await viewer.mutation(api.teams.refreshProfile, { teamId });
    expect(await owner.query(api.teams.members, { teamId })).toContainEqual(expect.objectContaining({ name: "Jordan Example", email, invitedBy: "user_owner" }));
    expect(JSON.stringify(await viewer.query(api.teams.members, { teamId }))).not.toContain(email);
    await t.withIdentity({ subject, name: "Jordan Example", email, emailVerified: false }).mutation(api.teams.refreshProfile, { teamId });
    expect(JSON.stringify(await owner.query(api.teams.members, { teamId }))).not.toContain(email);
    await owner.mutation(api.teams.removeMember, { teamId, subject });
    await expect(viewer.mutation(api.teams.refreshProfile, { teamId })).rejects.toThrow("FORBIDDEN");
  });
  it("rolls back the unused invitation and retirement marker together on audit failure", async () => {
    const { t, owner, teamId, issue, recipient } = await setup();
    const { invitationId } = await issue();
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    try {
      await expect(owner.mutation(api.invitations.removeUnused, { teamId, invitationId, reviewed: true })).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE");
    } finally { spy.mockRestore(); }
    expect(await t.run(ctx => ctx.db.query("retiredInvitationHashes").first())).toBeNull();
    expect(await recipient.mutation(api.invitations.inspect, { token })).toMatchObject({ invitationId });
  });
  it("rejects invalid limits and forbids removing used, foreign or unauthorized invitations", async () => {
    const { t, owner, teamId, recipient } = await setup();
    const args = { teamId, role: "viewer" as const, grantReviewed: true, tokenHash: await digest() };
    for (const [maxUses, expiryHours] of [[0, 1], [101, 24], [1.5, 24], [1, 0], [1, 721], [1, 1.5]]) {
      await expect(owner.mutation(api.invitations.create, { ...args, maxUses, expiryHours })).rejects.toThrow("INVALID_INVITATION");
    }
    const { invitationId } = await owner.mutation(api.invitations.create, { ...args, maxUses: 2, expiryHours: 3 });
    const removal = { teamId, invitationId, reviewed: true };
    for (const client of [t, recipient]) await expect(client.mutation(api.invitations.removeUnused, removal)).rejects.toThrow();
    const other = await owner.mutation(api.teams.create, { name: "Other" });
    await expect(owner.mutation(api.invitations.removeUnused, { ...removal, teamId: other })).rejects.toThrow("NOT_FOUND");
    await expect(owner.mutation(api.invitations.removeUnused, { ...removal, reviewed: false })).rejects.toThrow();
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    await recipient.mutation(api.invitations.accept, { expected, token, joinReviewed: true });
    await expect(recipient.mutation(api.invitations.removeUnused, removal)).rejects.toThrow("FORBIDDEN");
    await expect(owner.mutation(api.invitations.removeUnused, removal)).rejects.toThrow("INVITATION_USED");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_recipient" });
    await expect(recipient.mutation(api.invitations.inspect, { token })).rejects.toThrow("INVITATION_UNAVAILABLE");
    const clients = ["user_two", "user_three"].map(subject => t.withIdentity({ subject }));
    const outcomes = await Promise.allSettled(clients.map(client => client.mutation(api.invitations.accept, { expected, token, joinReviewed: true })));
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const [record] = await owner.query(api.invitations.list, { teamId });
    expect(record).toMatchObject({ maxUses: 2, issuedBy: "user_owner", state: "accepted" });
    expect(record.joined).toHaveLength(2);
    expect(record.expiresAt - record.createdAt).toBeCloseTo(10800000, -2);
  });
  it("audits unused removal, invalidates old links and refuses digest reuse", async () => {
    const { owner, teamId, recipient, issue } = await setup();
    const { invitationId } = await issue();
    await owner.mutation(api.invitations.revoke, { teamId, invitationId });
    await owner.mutation(api.invitations.removeUnused, { teamId, invitationId, reviewed: true });
    expect(await owner.query(api.invitations.list, { teamId })).toEqual([]);
    expect(await owner.query(api.teams.events, { teamId })).toContainEqual(expect.objectContaining({ kind: "invitation.deleted", entityId: invitationId }));
    await expect(recipient.mutation(api.invitations.inspect, { token })).rejects.toThrow();
    await expect(issue()).rejects.toThrow("INVALID_INVITATION");
  });
  it("exposes verified email to current owners only and binds inviter to the membership", async () => {
    const { t, owner, teamId, issue } = await setup();
    const member = t.withIdentity({ subject: "user_alias", name: "Casey Example", email: "casey@example.test", emailVerified: true });
    await issue();
    const expected = await member.mutation(api.invitations.inspect, { token });
    await member.mutation(api.invitations.accept, { expected, token, joinReviewed: true });
    expect(await owner.query(api.teams.members, { teamId })).toContainEqual(expect.objectContaining({ name: "Casey Example", email: "casey@example.test", invitedBy: "user_owner" }));
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_admin", role: "admin" });
    const admin = t.withIdentity({ subject: "user_admin", role: "owner" });
    expect(JSON.stringify(await admin.query(api.teams.members, { teamId }))).not.toContain("casey@example.test");
    await expect(admin.mutation(api.teams.refreshProfile, { teamId: await owner.mutation(api.teams.create, { name: "Other" }) })).rejects.toThrow("FORBIDDEN");
  });
  it("denies anonymous and nonowner creation/list/revocation, ignoring claimed roles", async () => {
    const { t, owner, teamId, issue } = await setup();
    const invitation = await issue();
    for (const role of ["admin", "developer", "viewer"] as const) await owner.mutation(api.teams.setMember, { teamId, subject: `user_${role}`, role });
    for (const client of [t, t.withIdentity({ subject: "user_outsider", role: "owner" }), ...["admin", "developer", "viewer"].map(role => t.withIdentity({ subject: `user_${role}` }))]) {
      await expect(client.mutation(api.invitations.create, { teamId, tokenHash: await digest("b".repeat(64)), role: "admin", grantReviewed: true })).rejects.toThrow();
      await expect(client.query(api.invitations.list, { teamId })).rejects.toThrow();
      await expect(client.mutation(api.invitations.revoke, { teamId, invitationId: invitation.invitationId })).rejects.toThrow();
    }
    await expect(t.mutation(api.invitations.inspect, { token })).rejects.toThrow("UNAUTHENTICATED");
    await expect(t.mutation(api.invitations.accept, { token, expected: { invitationId: invitation.invitationId, teamId, teamName: "Invitation fixture", role: "viewer", expiresAt: invitation.expiresAt }, joinReviewed: true })).rejects.toThrow("UNAUTHENTICATED");
  });
  it("requires explicit review, validates hashes and excludes owner invitations", async () => {
    const { owner, teamId } = await setup();
    await expect(owner.mutation(api.invitations.create, { teamId, tokenHash: await digest(), role: "viewer", grantReviewed: false })).rejects.toThrow("INVITATION_REVIEW_REQUIRED");
    await expect(owner.mutation(api.invitations.create, { teamId, tokenHash: "bad", role: "viewer", grantReviewed: true })).rejects.toThrow("INVALID_INVITATION");
    // @ts-expect-error Owner promotion remains an explicit existing membership-management operation.
    await expect(owner.mutation(api.invitations.create, { teamId, tokenHash: await digest(), role: "owner", grantReviewed: true })).rejects.toThrow();
  });
  it("never exposes the token/hash in owner metadata and does not disclose a team for an invalid token", async () => {
    const { owner, recipient, teamId, issue } = await setup();
    await issue();
    const entries = await owner.query(api.invitations.list, { teamId });
    expect(JSON.stringify(entries)).not.toContain(token);
    expect(JSON.stringify(entries)).not.toContain(await digest());
    await expect(recipient.mutation(api.invitations.inspect, { token: "b".repeat(64) })).rejects.toThrow("INVITATION_UNAVAILABLE");
    await expect(recipient.mutation(api.invitations.inspect, { token: "bad" })).rejects.toThrow("INVITATION_UNAVAILABLE");
    expect(await recipient.query(api.teams.mine, {})).toEqual([]);
  });
  it("accepts once as the authenticated recipient, persisting membership and audit atomically", async () => {
    const { owner, recipient, teamId, issue } = await setup();
    await issue();
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    expect((await recipient.query(api.teams.mine, {}))).toEqual([]);
    await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: false })).rejects.toThrow("INVITATION_REVIEW_REQUIRED");
    await recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true });
    expect((await recipient.query(api.teams.mine, {}))[0]).toMatchObject({ team: { _id: teamId }, role: "viewer" });
    const events = await owner.query(api.teams.events, { teamId });
    expect(events.some(event => event.kind === "invitation.accepted" && event.actor === "user_recipient")).toBe(true);
    expect(events.some(event => event.kind === "membership.changed" && event.actor === "user_recipient")).toBe(true);
    await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true })).rejects.toThrow("INVITATION_UNAVAILABLE");
  });
  it("rejects changed snapshots, revocation, expiry and revoked issuer authority without granting access", async () => {
    for (const change of ["snapshot", "revoke", "expire", "issuer"] as const) {
      const { t, owner, recipient, teamId, issue } = await setup();
      const invite = await issue();
      const expected = await recipient.mutation(api.invitations.inspect, { token });
      if (change === "snapshot") expected.teamName = "Forged";
      if (change === "revoke") await owner.mutation(api.invitations.revoke, { teamId, invitationId: invite.invitationId });
      if (change === "expire") await t.run(ctx => ctx.db.patch("invitations", invite.invitationId, { expiresAt: 0 }));
      if (change === "issuer") { await owner.mutation(api.teams.setMember, { teamId, subject: "user_secondOwner", role: "owner" }); await owner.mutation(api.teams.setMember, { teamId, subject: "user_owner", role: "admin" }); }
      await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true })).rejects.toThrow("INVITATION_UNAVAILABLE");
      expect(await recipient.query(api.teams.mine, {})).toEqual([]);
    }
  });
  it("does not upgrade an existing member and binds revocation to the supplied authorized team", async () => {
    const { owner, recipient, teamId, issue } = await setup();
    const invite = await issue();
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_recipient", role: "developer" });
    const invitationsBefore = await owner.query(api.invitations.list, { teamId });
    const eventsBefore = await owner.query(api.teams.events, { teamId });
    await expect(recipient.mutation(api.invitations.inspect, { token })).resolves.toEqual({ ...expected, alreadyMember: true });
    await expect(owner.mutation(api.invitations.inspect, { token })).resolves.toEqual({ ...expected, alreadyMember: true });
    await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true })).rejects.toThrow("ALREADY_MEMBER");
    expect(await owner.query(api.invitations.list, { teamId })).toEqual(invitationsBefore);
    expect(await owner.query(api.teams.events, { teamId })).toEqual(eventsBefore);
    const otherTeam = await owner.mutation(api.teams.create, { name: "Other fixture" });
    await expect(owner.mutation(api.invitations.revoke, { teamId: otherTeam, invitationId: invite.invitationId })).rejects.toThrow("NOT_FOUND");
    expect((await recipient.query(api.teams.mine, {}))[0].role).toBe("developer");
    await owner.mutation(api.invitations.revoke, { teamId, invitationId: invite.invitationId });
    await expect(recipient.mutation(api.invitations.inspect, { token })).rejects.toThrow("INVITATION_UNAVAILABLE");
  });
  it("bounds creation and acceptance without exposing other membership records", async () => {
    const { t, recipient, teamId, issue } = await setup();
    await issue();
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    await t.run(async ctx => { for (let index = 0; index < 99; index++) await ctx.db.insert("memberships", { teamId, subject: `user_fixture${index}`, role: "viewer" }); });
    await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true })).rejects.toThrow("MEMBER_LIMIT");
    expect(await recipient.query(api.teams.mine, {})).toEqual([]);
  });
  it("allows only one distinct recipient to consume an invitation", async () => {
    const { t, recipient, issue } = await setup();
    await issue();
    const second = t.withIdentity({ subject: "user_otherRecipient" });
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    const outcomes = await Promise.allSettled([recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true }), second.mutation(api.invitations.accept, { token, expected, joinReviewed: true })]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
  });
  it("rolls membership and consumption back when audit persistence fails", async () => {
    const { t, recipient, issue } = await setup();
    const record = await issue();
    const expected = await recipient.mutation(api.invitations.inspect, { token });
    const spy = vi.spyOn(auth, "audit").mockRejectedValue(new Error("SYNTHETIC_AUDIT_FAILURE"));
    try { await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true })).rejects.toThrow("SYNTHETIC_AUDIT_FAILURE"); }
    finally { spy.mockRestore(); }
    expect(await recipient.query(api.teams.mine, {})).toEqual([]);
    expect((await t.run(ctx => ctx.db.get("invitations", record.invitationId)))?.state).toBe("pending");
  });
  it("caps invitation metadata and rejects duplicate hashes without leaking them", async () => {
    const { t, owner, teamId, issue } = await setup();
    await issue();
    await expect(issue()).rejects.toThrow("INVALID_INVITATION");
    await t.run(async ctx => { for (let index = 0; index < 49; index++) await ctx.db.insert("invitations", { teamId, tokenHash: `synthetic_${index}`, role: "viewer", issuedBy: "user_owner", state: "revoked", expiresAt: 0 }); });
    await expect(owner.mutation(api.invitations.create, { teamId, tokenHash: await digest("b".repeat(64)), role: "viewer", grantReviewed: true })).rejects.toThrow("INVITATION_LIMIT");
    expect(await owner.query(api.invitations.list, { teamId })).toHaveLength(50);
  });
  it("caps recipient teams and rechecks stale roles, names and membership before acceptance", async () => {
    for (const change of ["teams", "role", "name", "member"] as const) {
      const { t, owner, recipient, teamId, issue } = await setup();
      const record = await issue();
      const expected = await recipient.mutation(api.invitations.inspect, { token });
      if (change === "teams") await t.run(async ctx => { for (let index = 0; index < 20; index++) { const other = await ctx.db.insert("teams", { name: `Synthetic ${index}`, createdBy: "user_otherOwner" }); await ctx.db.insert("memberships", { teamId: other, subject: "user_recipient", role: "viewer" }); } });
      if (change === "role") await t.run(ctx => ctx.db.patch("invitations", record.invitationId, { role: "admin" }));
      if (change === "name") await t.run(ctx => ctx.db.patch("teams", teamId, { name: "Changed team name" }));
      if (change === "member") await owner.mutation(api.teams.setMember, { teamId, subject: "user_recipient", role: "developer" });
      await expect(recipient.mutation(api.invitations.accept, { token, expected, joinReviewed: true })).rejects.toThrow(change === "teams" ? "TEAM_LIMIT" : change === "member" ? "ALREADY_MEMBER" : "INVITATION_UNAVAILABLE");
      expect((await t.run(ctx => ctx.db.get("invitations", record.invitationId)))?.state).toBe("pending");
    }
  });
});
