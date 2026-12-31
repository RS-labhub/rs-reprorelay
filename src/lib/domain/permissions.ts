export const roles = ["owner", "admin", "developer", "viewer"] as const;
export type Role = (typeof roles)[number];
export type Permission = "read" | "report:write" | "run:execute" | "run:approve" | "target:manage" | "member:manage" | "team:rename" | "proposal:review" | "evidence:write" | "evidence:review";

const grants: Record<Role, readonly Permission[]> = {
  owner: ["read", "report:write", "run:execute", "run:approve", "target:manage", "member:manage", "team:rename", "proposal:review", "evidence:write", "evidence:review"],
  admin: ["read", "report:write", "run:execute", "run:approve", "target:manage", "proposal:review", "evidence:write", "evidence:review"],
  developer: ["read", "report:write", "run:execute", "evidence:write"],
  viewer: ["read"],
};

export function can(role: Role, permission: Permission): boolean {
  return grants[role].includes(permission);
}
