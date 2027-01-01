// Synthetic state adapter only. The real application never imports this file.
import { useState } from "react";
import { ConvexError } from "convex/values";
import { AccessSettings } from "../../src/components/workspace/access-settings";
import { TargetSettings } from "../../src/components/workspace/target-settings";
import type { TeamMembers, TeamTargets, VisibleMembership, SettingsSection } from "../../src/components/workspace/types";
import type { Id } from "../../convex/_generated/dataModel";
import type { Role } from "../../src/lib/domain/permissions";

export function SyntheticSettings({ membership, section, scenario, onNavigationLockChange, request, onSelfChange }: {
  membership: VisibleMembership; section: SettingsSection; scenario: string; onNavigationLockChange: (locked: boolean) => void; request: () => Promise<void>; onSelfChange: (role?: Role) => void;
}) {
  const teamId = membership.team._id;
  const initialMembers = [
    { subject: "user_owner", role: membership.role },
    { subject: "user_known", role: "developer" as const },
    ...(scenario === "settings-coowners" || scenario === "settings-last-owner" ? [{ subject: "user_second", role: "owner" as const }] : []),
    ...(scenario === "settings-long" ? [{ subject: "user_" + "x".repeat(150), role: "viewer" as const }] : []),
  ];
  const [members, setMembers] = useState<TeamMembers>(initialMembers.map((m, i) => ({ ...m, ...(scenario === "settings-duplicates" ? { name: "Sam Example", email: `sam${i}@example.test` } : {}), _id: `synthetic_member_${i}` as Id<"memberships">, _creationTime: 1, teamId })));
  const [targets, setTargets] = useState<TeamTargets>(scenario === "settings-empty" ? [] : [{ _id: "synthetic_target_1" as Id<"targets">, _creationTime: 1, teamId, name: "Synthetic checkout", origin: "https://fixture.reprorelay.dev", enabled: true, createdBy: "user_owner" }]);
  async function mutate() {
    await request();
    if (scenario === "settings-failed") throw new Error("synthetic raw provider payload must never appear");
    if (scenario === "settings-denied") throw new ConvexError("FORBIDDEN");
    if (scenario === "settings-last-owner") throw new ConvexError("LAST_OWNER");
    if (scenario === "settings-duplicate") throw new ConvexError("TARGET_EXISTS");
  }
  return section === "access" ? <AccessSettings membership={membership} members={scenario === "settings-loading" ? undefined : members} currentSubject="user_owner" onNavigationLockChange={onNavigationLockChange} actions={{
    setMember: async (subject, role) => { await mutate(); setMembers((current) => current.some((m) => m.subject === subject) ? current.map((m) => m.subject === subject ? { ...m, role } : m) : [...current, { _id: `synthetic_member_${current.length}` as Id<"memberships">, _creationTime: 1, teamId, subject, role }]); if (subject === "user_owner") onSelfChange(role); },
    removeMember: async (subject) => { await mutate(); setMembers((current) => current.filter((m) => m.subject !== subject)); if (subject === "user_owner") onSelfChange(); },
  }} /> : <TargetSettings membership={membership} targets={scenario === "settings-loading" ? undefined : targets} onNavigationLockChange={onNavigationLockChange} actions={{
    register: async (input) => { await mutate(); setTargets((current) => [...current, { _id: `synthetic_target_${current.length + 1}` as Id<"targets">, _creationTime: 1, teamId, name: input.name, origin: input.origin, enabled: true, createdBy: "user_owner" }]); },
    setEnabled: async (targetId, enabled) => { await mutate(); setTargets((current) => current.map((target) => target._id === targetId ? { ...target, enabled } : target)); },
  }} />;
}
