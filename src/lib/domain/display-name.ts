export function displayName(user: { firstName?: string | null; lastName?: string | null } | null | undefined): string {
  return [user?.firstName, user?.lastName].map((part) => part?.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ") || "Your account";
}
