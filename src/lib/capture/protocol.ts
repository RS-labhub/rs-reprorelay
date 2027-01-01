import { z } from "zod";
import { actionSchema } from "../domain/plan";

export { CAPTURE_LIFETIME_MS, CAPTURE_HEARTBEAT_MS, CAPTURE_CONNECTION_TIMEOUT_MS } from "./wire";
const base = {
  protocol: z.literal("reprorelay_capture"),
  version: z.literal(1),
  sessionId: z.string().uuid(),
};
export const captureCommandSchema = z.object({
  ...base,
  kind: z.enum(["hello", "heartbeat", "pause", "resume", "stop", "discard"]),
  path: z.string().min(1).max(300),
}).strict();
export const captureStateSchema = z.object({
  ...base,
  kind: z.literal("state"),
  sequence: z.number().int().nonnegative().max(10000),
  status: z.enum(["awaiting_consent", "recording", "paused", "stopped", "interrupted", "discarded"]),
  clicks: z.array(actionSchema).max(11).refine((steps) => steps.every((step) => step.kind === "click" && step.selector === step.selector.trim())),
  warning: z.boolean(),
  reason: z.enum(["unsupported", "limit", "connection", "expired", "navigation"]).optional(),
}).strict();
export type CaptureState = z.infer<typeof captureStateSchema>;
export type CaptureCommand = z.infer<typeof captureCommandSchema>["kind"];
