import { z } from "zod";

// Selectors are deliberately limited to stable data-testid hooks, not arbitrary CSS/JS.
const selector = z.string().regex(/^\[data-testid="[a-zA-Z0-9_-]{1,64}"\]$/);
export const actionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("click"), selector }).strict(),
  z.object({ kind: z.literal("assert_text"), selector, expected: z.string().min(1).max(300) }).strict(),
]);
export const actionsSchema = z.array(actionSchema).min(1).max(12).refine(
  (steps) => steps.some((step) => step.kind === "assert_text"),
  "At least one assertion is required",
);
export const planSchema = z.object({
  version: z.literal(1),
  origin: z.string().url(),
  path: z.string().min(1).max(300),
  actions: actionsSchema,
}).strict();
export type ReproductionPlan = z.infer<typeof planSchema>;

/** Conservative syntactic guard; infra egress/DNS checks are still required before production. */
export function publicOrigin(value: string): string {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      url.pathname !== "/" || url.search || url.hash ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example|lan|home|arpa)$/.test(host)) {
    throw new Error("An exact public HTTPS origin without credentials, port, or path is required");
  }
  return url.origin;
}

export function safePath(path: string): string {
  // No query strings, fragments, escaped separators or backslashes in the first slice.
  if (!/^\/[a-zA-Z0-9/_-]*$/.test(path) || path.startsWith("//") || path.length > 300) {
    throw new Error("Use a relative pathname without query, fragment or encoded characters");
  }
  return path;
}

export function buildPlan(input: ReproductionPlan): ReproductionPlan {
  const parsed = planSchema.parse(input);
  return { ...parsed, origin: publicOrigin(parsed.origin), path: safePath(parsed.path) };
}

export const assertionSchema = z.object({
  step: z.number().int().min(0).max(11),
  passed: z.boolean(),
}).strict();
export const resultSchema = z.object({
  assertions: z.array(assertionSchema).min(1).max(12),
}).strict();
export type RunResult = z.infer<typeof resultSchema>;

export function validateResult(plan: ReproductionPlan, input: RunResult): RunResult {
  const result = resultSchema.parse(input);
  const expected = plan.actions.flatMap((action, i) => action.kind === "assert_text" ? [i] : []);
  if (result.assertions.length !== expected.length ||
      result.assertions.some((assertion, i) => assertion.step !== expected[i])) {
    throw new Error("Results must match every approved assertion in order");
  }
  return result;
}
