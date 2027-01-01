import { z } from "zod";
import { actionSchema, buildPlan, publicOrigin, safePath, type ReproductionPlan } from "./plan";

export const MAX_CAPTURED_CLICKS = 11;

const targetSchema = z.object({
  origin: z.string().max(2048).refine((value) => value === value.trim()),
  path: z.string().min(1).max(300).refine((value) => value === value.trim()),
}).strict();

const capturedClickSchema = actionSchema.transform((action, ctx) => {
  if (action.kind === "click" && action.selector === action.selector.trim()) return action;
  ctx.addIssue({ code: "custom", message: "Only click selectors may be captured" });
  return z.NEVER;
});

const captureSchema = targetSchema.extend({
  version: z.literal(1),
  kind: z.literal("reporter_steps"),
  clicks: z.array(capturedClickSchema).min(1).max(MAX_CAPTURED_CLICKS),
}).strict();

const reviewedAssertionSchema = actionSchema.transform((action, ctx) => {
  if (action.kind === "assert_text" && action.selector === action.selector.trim()) return action;
  ctx.addIssue({ code: "custom", message: "Captured clicks must be referenced by index" });
  return z.NEVER;
});

const reviewSchema = z.object({
  reviewedForSensitiveData: z.literal(true),
  steps: z.array(z.union([
    z.object({ kind: z.literal("captured_click"), index: z.number().int().min(0).max(MAX_CAPTURED_CLICKS - 1) }).strict(),
    reviewedAssertionSchema,
  ])).min(1).max(12),
}).strict();

export type ReporterCapture = z.infer<typeof captureSchema>;

/**
 * Validates supplied data against a caller-provided target snapshot.
 * Callers must obtain that snapshot through current team authorization.
 * This does not establish consent, target ownership or browser provenance.
 */
export function validateReporterCapture(input: unknown, targetInput: unknown): ReporterCapture {
  try {
    const target = targetSchema.parse(targetInput);
    const capture = captureSchema.parse(input);
    const origin = publicOrigin(target.origin);
    const path = safePath(target.path);
    if (publicOrigin(capture.origin) !== origin || safePath(capture.path) !== path) throw new Error();
    return { ...capture, origin, path };
  } catch {
    throw new Error("INVALID_REPORTER_CAPTURE");
  }
}

/**
 * Produces an inert plan from retained clicks and manually supplied expectations.
 * Review is local data, not independent sharing review or run approval.
 */
export function buildReviewedCapturePlan(captureInput: unknown, targetInput: unknown, reviewInput: unknown): ReproductionPlan {
  const capture = validateReporterCapture(captureInput, targetInput);
  try {
    const review = reviewSchema.parse(reviewInput);
    let previousIndex = -1;
    const actions = review.steps.map((step) => {
      if (step.kind === "assert_text") return step;
      if (step.index <= previousIndex || step.index >= capture.clicks.length) throw new Error();
      previousIndex = step.index;
      return capture.clicks[step.index];
    });
    return buildPlan({ version: 1, origin: capture.origin, path: capture.path, actions });
  } catch {
    throw new Error("INVALID_CAPTURE_REVIEW");
  }
}
