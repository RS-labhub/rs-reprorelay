import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import { notificationProblem } from "../../src/lib/ui/notification-problem";

describe("notification read failures", () => {
  it.each(["notifications:list", "notifications.js:list"])("identifies the missing %s query without exposing diagnostics", identifier => {
    const error = new Error(`[CONVEX Q(notifications:list)] Server Error\nCould not find public function for '${identifier}'. Synthetic private provider details.`);
    expect(notificationProblem(error)).toBe("not_installed");
  });

  it.each(["UNAUTHENTICATED", "FORBIDDEN", "TEAM_DELETED", "NOT_FOUND"])("preserves structured %s access denial", code => {
    expect(notificationProblem(new ConvexError(code))).toBe("denied");
  });

  it.each([new Error("Synthetic private provider response"), new Error("FORBIDDEN"), new Error("Could not find public function for 'reports:list'."), "Could not find public function for 'notifications:list'.", null, new ConvexError({ code: "FORBIDDEN", detail: "unrecognized shape" })])("keeps unknown or unrelated failures generic", error => {
    expect(notificationProblem(error)).toBe("unavailable");
  });
});
