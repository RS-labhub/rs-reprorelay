/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_owner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Settings fixture" });
  for (const role of ["admin", "developer", "viewer"] as const) await owner.mutation(api.teams.setMember, { teamId, subject: `user_${role}`, role });
  const targetId = await owner.mutation(api.targets.register, { teamId, name: "Synthetic authorized target", origin: "https://fixture.reprorelay.dev", authorizedToTest: true });
  return { t, owner, teamId, targetId };
}

describe("access and target settings authorization contracts", () => {
  it("denies anonymous and nonmember settings reads and mutations", async () => {
    const { t, teamId, targetId } = await setup();
    for (const [client, error] of [[t, "UNAUTHENTICATED"], [t.withIdentity({ subject: "user_outsider", role: "owner" }), "FORBIDDEN"]] as const) {
      await expect(client.query(api.teams.members, { teamId })).rejects.toThrow(error);
      await expect(client.query(api.targets.list, { teamId })).rejects.toThrow(error);
      await expect(client.mutation(api.teams.setMember, { teamId, subject: "user_new", role: "admin" })).rejects.toThrow(error);
      await expect(client.mutation(api.teams.removeMember, { teamId, subject: "user_viewer" })).rejects.toThrow(error);
      await expect(client.mutation(api.targets.register, { teamId, name: "Denied", origin: "https://denied.reprorelay.dev", authorizedToTest: true })).rejects.toThrow(error);
      await expect(client.mutation(api.targets.setEnabled, { targetId, enabled: false })).rejects.toThrow(error);
    }
  });
  it("lets members read but only owners change access and only admins/owners change targets", async () => {
    const { t, owner, teamId, targetId } = await setup();
    for (const role of ["admin", "developer", "viewer"] as const) {
      const client = t.withIdentity({ subject: `user_${role}` });
      expect(await client.query(api.teams.members, { teamId })).toHaveLength(4);
      expect(await client.query(api.targets.list, { teamId })).toHaveLength(1);
      await expect(client.mutation(api.teams.setMember, { teamId, subject: `user_${role}`, role: "owner" })).rejects.toThrow("FORBIDDEN");
      await expect(client.mutation(api.teams.removeMember, { teamId, subject: "user_owner" })).rejects.toThrow("FORBIDDEN");
      if (role !== "admin") await expect(client.mutation(api.targets.setEnabled, { targetId, enabled: false })).rejects.toThrow("FORBIDDEN");
    }
    await t.withIdentity({ subject: "user_admin" }).mutation(api.targets.setEnabled, { targetId, enabled: false });
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: true });
  });
  it("does not allow an owner of another team to toggle a forged target or alter access", async () => {
    const { t, teamId, targetId } = await setup();
    const other = t.withIdentity({ subject: "user_otherOwner" });
    await other.mutation(api.teams.create, { name: "Other team" });
    await expect(other.mutation(api.targets.setEnabled, { targetId, enabled: false })).rejects.toThrow("FORBIDDEN");
    await expect(other.mutation(api.teams.setMember, { teamId, subject: "user_otherOwner", role: "owner" })).rejects.toThrow("FORBIDDEN");
  });
  it("protects the last owner after a stale multi-owner read and revokes removed subjects immediately", async () => {
    const { t, owner, teamId, targetId } = await setup();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_second", role: "owner" });
    const second = t.withIdentity({ subject: "user_second" });
    expect((await second.query(api.teams.members, { teamId })).filter((m) => m.role === "owner")).toHaveLength(2);
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_second" });
    await expect(owner.mutation(api.teams.setMember, { teamId, subject: "user_owner", role: "viewer" })).rejects.toThrow("LAST_OWNER");
    await expect(owner.mutation(api.teams.removeMember, { teamId, subject: "user_owner" })).rejects.toThrow("LAST_OWNER");
    await expect(second.query(api.teams.members, { teamId })).rejects.toThrow("FORBIDDEN");
    await expect(second.mutation(api.targets.setEnabled, { targetId, enabled: false })).rejects.toThrow("FORBIDDEN");
  });
  it("validates known subjects, attestation, public origins, duplicate origins and atomic audit records", async () => {
    const { owner, teamId, targetId } = await setup();
    await expect(owner.mutation(api.teams.setMember, { teamId, subject: "not-a-workos-subject", role: "viewer" })).rejects.toThrow("INVALID_WORKOS_SUBJECT");
    await expect(owner.mutation(api.targets.register, { teamId, name: "No attestation", origin: "https://other.reprorelay.dev", authorizedToTest: false })).rejects.toThrow("AUTHORIZATION_ATTESTATION_REQUIRED");
    for (const origin of ["http://localhost:3000", "https://127.0.0.1", "https://fixture.reprorelay.dev/path"]) await expect(owner.mutation(api.targets.register, { teamId, name: "Invalid", origin, authorizedToTest: true })).rejects.toThrow();
    await expect(owner.mutation(api.targets.register, { teamId, name: "Duplicate", origin: "https://fixture.reprorelay.dev/", authorizedToTest: true })).rejects.toThrow("TARGET_EXISTS");
    const before = await owner.query(api.teams.events, { teamId });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_known", role: "developer" });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_known", role: "viewer" });
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_known" });
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: false });
    await owner.mutation(api.targets.setEnabled, { targetId, enabled: true });
    const added = (await owner.query(api.teams.events, { teamId })).filter((event) => !before.some((old) => old._id === event._id));
    expect(added.map((event) => event.kind).sort()).toEqual(["membership.changed", "membership.changed", "membership.removed", "target.disabled", "target.enabled"].sort());
    expect(added.every((event) => event.teamId === teamId && event.actor === "user_owner")).toBe(true);
  });
});
