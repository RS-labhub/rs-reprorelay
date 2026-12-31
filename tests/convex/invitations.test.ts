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
