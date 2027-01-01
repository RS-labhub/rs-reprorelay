import type { BaseConvexClientOptions } from "convex/browser";

type Logger = Exclude<BaseConvexClientOptions["logger"], boolean | undefined>;
type Output = Pick<Console, "log" | "warn" | "error">;

// Convex logs rejected mutations even when their promise is handled by the UI.
// Keep the expected invitation denial out of Next.js's console-error overlay.
export function createTeamLogger(output: Output = console): Logger {
  return {
    logVerbose() {},
    log: (...args: unknown[]) => output.log(...args),
    warn: (...args: unknown[]) => output.warn(...args),
    error: (...args: unknown[]) => {
      const [message] = args;
      if (args.length === 1 && typeof message === "string" && /^\[CONVEX M\(invitations:(?:inspect|accept)\)\] /.test(message) && /\nUncaught ConvexError: INVITATION_UNAVAILABLE(?:\r?\n|$)/.test(message)) {
        output.log("[CONVEX] Invitation unavailable. Ask a current owner for a new link.");
        return;
      }
      output.error(...args);
    },
  };
}
