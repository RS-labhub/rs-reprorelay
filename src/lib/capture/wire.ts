export const CAPTURE_LIFETIME_MS = 10 * 60 * 1000;
export const CAPTURE_HEARTBEAT_MS = 1000;
export const CAPTURE_CONNECTION_TIMEOUT_MS = 5000;
const commands = ["hello", "heartbeat", "pause", "resume", "stop", "discard"] as const;
export type WireCommand = {
  protocol: "reprorelay_capture"; version: 1; sessionId: string; kind: typeof commands[number]; path: string;
};

/** Small target-side parser, with no vendor runtime or arbitrary message dispatch. */
export function parseCaptureCommand(input: unknown): WireCommand | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const data = input as Record<string, unknown>;
  const keys = Object.keys(data);
  if (keys.length !== 5 || !["protocol", "version", "sessionId", "kind", "path"].every((key) => keys.includes(key)) || data.protocol !== "reprorelay_capture" || data.version !== 1 ||
      typeof data.sessionId !== "string" || data.sessionId.length !== 36 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.sessionId) ||
      !commands.includes(data.kind as WireCommand["kind"]) || !supportedCapturePath(data.path)) return;
  return { protocol: "reprorelay_capture", version: 1, sessionId: data.sessionId, kind: data.kind as WireCommand["kind"], path: data.path as string };
}

export function supportedCapturePath(input: unknown): input is string {
  return typeof input === "string" && input.length >= 1 && input.length <= 300 && input === input.trim() &&
    /^\/[a-zA-Z0-9/_-]*$/.test(input) && !input.startsWith("//");
}
