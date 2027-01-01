import { ConvexError } from "convex/values";

export type NotificationProblem = "not_installed" | "denied" | "unavailable";

/** Classify a known provider failure without forwarding its text to the interface. */
export function notificationProblem(error: unknown): NotificationProblem {
  if (error instanceof ConvexError && typeof error.data === "string" && ["UNAUTHENTICATED", "FORBIDDEN", "TEAM_DELETED", "NOT_FOUND"].includes(error.data)) return "denied";
  if (error instanceof Error && /could not find public function for ['"]notifications(?:\.js)?:list['"]/i.test(error.message)) return "not_installed";
  return "unavailable";
}
