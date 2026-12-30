/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");

describe("workspace shell data contracts", () => {
  it("requires identity for both team listing and creation", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.teams.mine, {})).rejects.toThrow("UNAUTHENTICATED");
    await expect(t.mutation(api.teams.create, { name: "Developer team" })).rejects.toThrow("UNAUTHENTICATED");
  });
  it("does not use WorkOS organization roles to fill the team switcher", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "user_realOwner" });
    await owner.mutation(api.teams.create, { name: "Private developer team" });
    const outsider = t.withIdentity({ subject: "user_outsider", org_id: "org_synthetic", role: "owner" });
    expect(await outsider.query(api.teams.mine, {})).toEqual([]);
  });
  it("returns current database roles and removes memberships after revocation", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "user_owner" });
    const dev = t.withIdentity({ subject: "user_dev" });
    const teamId = await owner.mutation(api.teams.create, { name: "  Team workspace  " });
    await owner.mutation(api.teams.create, { name: "Not shared" });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_dev", role: "developer" });
    const entries = await dev.query(api.teams.mine, {});
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ team: { _id: teamId, name: "Team workspace" }, role: "developer" });
    await owner.mutation(api.teams.setMember, { teamId, subject: "user_dev", role: "viewer" });
    expect((await dev.query(api.teams.mine, {}))[0].role).toBe("viewer");
    await owner.mutation(api.teams.removeMember, { teamId, subject: "user_dev" });
    expect(await dev.query(api.teams.mine, {})).toEqual([]);
  });
  it("makes the creator owner atomically without accepting a client-supplied owner role", async () => {
    const t = convexTest(schema, modules);
    const user = t.withIdentity({ subject: "user_developer" });
    const id = await user.mutation(api.teams.create, { name: "Team" });
    expect(await user.query(api.teams.mine, {})).toMatchObject([{ team: { _id: id }, role: "owner" }]);
    await expect(user.mutation(api.teams.create, { name: " " })).rejects.toThrow();
    await expect(user.mutation(api.teams.create, { name: "x".repeat(81) })).rejects.toThrow();
  });
});
