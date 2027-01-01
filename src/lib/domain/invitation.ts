export const invitationRoles = ["viewer", "developer", "admin"] as const;
export type InvitationRole = typeof invitationRoles[number];
export const INVITATION_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const MAX_JOIN_COUNT = 100;
export const MAX_EXPIRY_HOURS = 30 * 24;
export function validInvitationLimits(maxUses: number, expiryHours: number): boolean {
  return Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= MAX_JOIN_COUNT && Number.isInteger(expiryHours) && expiryHours >= 1 && expiryHours <= MAX_EXPIRY_HOURS;
}
export const validInvitationSecret = (value: string): boolean => /^[a-f0-9]{64}$/.test(value);
export async function invitationHash(token: string): Promise<string> {
  if (!validInvitationSecret(token)) throw new Error("INVALID_INVITATION");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), byte => byte.toString(16).padStart(2, "0")).join("");
}
export function newInvitationSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
}
export function parseInvitationInput(value: string, origin: string): string | null {
  if (validInvitationSecret(value.trim())) return value.trim();
  try {
    const url = new URL(value.trim());
    return url.origin === origin && url.pathname === "/join" && !url.search && !url.username && !url.password && validInvitationSecret(url.hash.slice(1)) ? url.hash.slice(1) : null;
  } catch { return null; }
}
