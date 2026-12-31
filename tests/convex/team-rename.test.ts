/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";
import * as auth from "../../convex/lib/auth";

const modules = import.meta.glob("../../convex/**/*.ts");

async function fixture() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "user_renameowner" });
  const teamId = await owner.mutation(api.teams.create, { name: "Original team" });
  return { t, owner, teamId, input: { teamId, expectedTeamName: "Original team", name: "Renamed team" } };
}

describe("owner-authorized team renaming", () => {
  it("denies anonymous callers, outsiders and owners of another team without writes", async () => {
    const { t, owner, teamId, input } = await fixture();
    await expect(t.mutation(api.teams.rename, input)).rejects.toThrow("UNAUTHENTICATED");
    const outsider = t.withIdentity({ subject: "user_otherowner", role: "owner", org_id: "org_synthetic" });
    await outsider.mutation(api.teams.create, { name: "Another team" });
    await expect(outsider.mutation(api.teams.rename, input)).rejects.toThrow("FORBIDDEN");
    expect((await owner.query(api.teams.mine, {}))[0].team?.name).toBe("Original team");
    expect(await t.run(ctx => ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).collect())).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: "team.renamed" })]));
  });

  for (const role of ["viewer", "developer", "admin"] as const) {
    it(`denies a current ${role} even with owner claims`, async () => {
      const { t, owner, teamId, input } = await fixture();
      await owner.mutation(api.teams.setMember, { teamId, subject: "user_renamemember", role });
      await expect(t.withIdentity({ subject: "user_renamemember", role: "owner" }).mutation(api.teams.rename, input)).rejects.toThrow("FORBIDDEN");
      expect((await owner.query(api.teams.mine, {}))[0].team?.name).toBe("Original team");
    });
  }

  it("rejects stale names and invalid values without changing the name or adding rename audits", async () => {
    const { t, owner, teamId, input } = await fixture();
    await expect(owner.mutation(api.teams.rename, { ...input, expectedTeamName: "Stale name" })).rejects.toThrow("TEAM_CHANGED");
    for (const name of ["   ", "x".repeat(81)]) await expect(owner.mutation(api.teams.rename, { ...input, name })).rejects.toThrow("INVALID_NAME");
    expect((await owner.query(api.teams.mine, {}))[0].team?.name).toBe("Original team");
    expect(await t.run(ctx => ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).collect())).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: "team.renamed" })]));
  });

  it("rechecks owner membership after demotion, removal and team closure", async () => {
    const { t, owner, teamId, input } = await fixture();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_renamecoowner", role: "owner" });
    const coowner = t.withIdentity({ subject: "user_renamecoowner" });
    await coowner.mutation(api.teams.setMember, { teamId, subject: "user_renameowner", role: "admin" });
    await expect(owner.mutation(api.teams.rename, input)).rejects.toThrow("FORBIDDEN");
    await coowner.mutation(api.teams.removeMember, { teamId, subject: "user_renameowner" });
    await expect(owner.mutation(api.teams.rename, input)).rejects.toThrow("FORBIDDEN");
    await coowner.mutation(api.teams.deleteEmpty, { teamId, expectedTeamName: "Original team", typedTeamName: "Original team", deletionReviewed: true });
    await expect(coowner.mutation(api.teams.rename, input)).rejects.toThrow("TEAM_DELETED");
  });

  it("trims the new name, preserves team identity and memberships, and audits the change atomically", async () => {
    const { t, owner, teamId, input } = await fixture();
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_renamereader", role: "viewer" });
    const before = await owner.query(api.teams.members, { teamId });
    await owner.mutation(api.teams.rename, { ...input, name: "  Renamed team  " });
    expect(await owner.query(api.teams.mine, {})).toMatchObject([{ team: { _id: teamId, name: "Renamed team" }, role: "owner" }]);
    expect(await owner.query(api.teams.members, { teamId })).toEqual(before);
    expect(await t.withIdentity({ subject: "user_renamereader" }).query(api.teams.mine, {})).toMatchObject([{ team: { _id: teamId, name: "Renamed team" }, role: "viewer" }]);
    await owner.mutation(api.teams.rename, { teamId, expectedTeamName: "Renamed team", name: "Renamed team" });
    const events = await t.run(ctx => ctx.db.query("events").withIndex("by_team", q => q.eq("teamId", teamId)).collect());
    expect(events.filter(event => event.kind === "team.renamed")).toEqual([expect.objectContaining({ actor: "user_renameowner", teamId, entityId: teamId })]);
  });

  it("rolls back a name change when its audit cannot be recorded", async () => {
    const { owner, input } = await fixture();
    const audit = vi.spyOn(auth, "audit").mockRejectedValueOnce(new Error("Synthetic audit failure"));
    try {
      await expect(owner.mutation(api.teams.rename, input)).rejects.toThrow("Synthetic audit failure");
      expect((await owner.query(api.teams.mine, {}))[0].team?.name).toBe("Original team");
    } finally { audit.mockRestore(); }
  });
});
