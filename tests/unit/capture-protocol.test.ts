import { describe, expect, it } from "vitest";
import { parseCaptureCommand, supportedCapturePath } from "../../src/lib/capture/wire";
import { captureCommandSchema, captureStateSchema } from "../../src/lib/capture/protocol";

const message = { protocol: "reprorelay_capture", version: 1, sessionId: "5bc30fb0-46e2-40eb-bede-a2c93d56b482", kind: "hello", path: "/navigation" };
describe("bounded target recorder protocol", () => {
  it.each(["hello", "heartbeat", "pause", "resume", "stop", "discard"])("accepts only a fixed lifecycle command: %s", (kind) => {
    expect(parseCaptureCommand({ ...message, kind })).toEqual(captureCommandSchema.parse({ ...message, kind }));
  });
  it.each([
    null, [], "synthetic", { ...message, kind: "execute" }, { ...message, command: "synthetic" },
    { ...message, token: "synthetic" }, { ...message, version: 2 }, { ...message, sessionId: "other" },
    { ...message, sessionId: message.sessionId + "\n" }, { ...message, path: "/?token=synthetic" },
    { ...message, path: "/navigation\n" }, { ...message, path: "//other.dev" },
  ])("rejects malformed or expanded target commands", (input) => expect(parseCaptureCommand(input)).toBeUndefined());
  it.each(["/", "/navigation", "/a_b/c-d"])("accepts a bounded literal path", (path) => expect(supportedCapturePath(path)).toBe(true));
  it.each(["", "/a?b", "/a#b", "/../", "/a\\b", "/%2f", "/" + "a".repeat(300)])("rejects an unsupported path", (path) => expect(supportedCapturePath(path)).toBe(false));
  it("rejects text, form values and extra authority in target observations", () => {
    const state = { ...message, kind: "state", sequence: 1, status: "recording", warning: false, clicks: [{ kind: "click", selector: '[data-testid="menu-toggle"]' }] };
    expect(captureStateSchema.safeParse(state).success).toBe(false);
    const { path: unusedPath, ...bounded } = state;
    expect(unusedPath).toBe("/navigation");
    expect(captureStateSchema.safeParse(bounded).success).toBe(true);
    for (const invalid of [
      { ...bounded, sequence: -1 }, { ...bounded, approved: true },
      { ...bounded, clicks: [{ kind: "click", selector: '[data-testid="menu-toggle"]', value: "synthetic" }] },
      { ...bounded, clicks: [{ kind: "assert_text", selector: '[data-testid="menu-toggle"]', expected: "synthetic" }] },
      { ...bounded, clicks: Array.from({ length: 12 }, () => bounded.clicks[0]) },
    ]) expect(captureStateSchema.safeParse(invalid).success).toBe(false);
  });
});
