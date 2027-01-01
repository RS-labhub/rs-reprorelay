import { describe, expect, it, vi } from "vitest";
import { createTeamLogger } from "../../src/lib/ui/convex-logger";

function output() { return { log: vi.fn(), warn: vi.fn(), error: vi.fn() }; }
const rejected = (operation = "invitations:inspect", code = "INVITATION_UNAVAILABLE") => `[CONVEX M(${operation})] [Request ID: synthetic] Server Error\nUncaught ConvexError: ${code}\n    at unavailable (../convex/invitations.ts:10:20)\n`;

describe("handled invitation diagnostics", () => {
  it.each(["invitations:inspect", "invitations:accept"])("keeps the expected %s rejection informational without its provider stack", operation => {
    const sink = output();
    createTeamLogger(sink).error(rejected(operation));
    expect(sink.error).not.toHaveBeenCalled();
    expect(sink.log).toHaveBeenCalledExactlyOnceWith("[CONVEX] Invitation unavailable. Ask a current owner for a new link.");
  });

  it.each([
    rejected("invitations:inspect", "UNAUTHENTICATED"),
    rejected("invitations:inspect", "FORBIDDEN"),
    rejected("invitations:inspect", "INVITATION_UNAVAILABLE_EXTRA"),
    rejected("invitations:create"),
    rejected("reports:save"),
    "[CONVEX FATAL ERROR] INVITATION_UNAVAILABLE",
    "[CONVEX M(invitations:inspect)] Server Error\nUnexpected failure: INVITATION_UNAVAILABLE",
    "[CONVEX M(invitations:inspect)] Server Error\nUncaught Error: INVITATION_UNAVAILABLE",
    new Error(rejected()),
    { message: rejected() },
  ])("preserves unrelated or unrecognized failures", message => {
    const sink = output();
    createTeamLogger(sink).error(message);
    expect(sink.error).toHaveBeenCalledExactlyOnceWith(message);
    expect(sink.log).not.toHaveBeenCalled();
  });

  it("preserves extra diagnostics and normal logs, while verbose logging stays off", () => {
    const sink = output();
    const logger = createTeamLogger(sink);
    logger.error(rejected(), "additional failure");
    logger.log("message", 1);
    logger.warn("warning", 2);
    logger.logVerbose("verbose");
    expect(sink.error).toHaveBeenCalledExactlyOnceWith(rejected(), "additional failure");
    expect(sink.log).toHaveBeenCalledExactlyOnceWith("message", 1);
    expect(sink.warn).toHaveBeenCalledExactlyOnceWith("warning", 2);
  });
});
