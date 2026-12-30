import { actionSchema, actionsSchema, buildPlan, publicOrigin, safePath, type ReproductionPlan } from "./plan";

export type PlanDraftAction = { id: string; kind: "click" | "assert_text"; testId: string; expected: string };
export type PlanDraft = { path: string; actions: PlanDraftAction[] };
export type PlanDraftErrors = { path?: string; origin?: string; actions?: string; fields: Record<string, { testId?: string; expected?: string }> };
export type PlanDraftValidation = { ok: true; plan: ReproductionPlan } | { ok: false; errors: PlanDraftErrors };

export function validatePlanDraft(origin: string, draft: PlanDraft): PlanDraftValidation {
  const errors: PlanDraftErrors = { fields: {} };
  try { publicOrigin(origin); } catch { errors.origin = "The approved target origin is unavailable or unsupported. Ask an admin to review the target."; }
  try { safePath(draft.path); } catch { errors.path = "Use a relative pathname starting with / (up to 300 characters), without queries, fragments, encoded characters, or backslashes."; }
  const actions = draft.actions.map((row) => row.kind === "click" ? { kind: row.kind, selector: `[data-testid="${row.testId}"]` } : { kind: row.kind, selector: `[data-testid="${row.testId}"]`, expected: row.expected });
  draft.actions.forEach((row, index) => {
    const parsed = actionSchema.safeParse(actions[index]);
    if (!parsed.success) {
      const fields: { testId?: string; expected?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "selector") fields.testId = "Enter a test ID with 1 to 64 letters, numbers, underscores, or hyphens. Arbitrary selectors are not supported.";
        if (issue.path[0] === "expected") fields.expected = "Enter expected text using 1 to 300 characters. Whitespace is preserved.";
      }
      errors.fields[row.id] = fields;
    }
  });
  if (actions.length < 1 || actions.length > 12) errors.actions = "Use between 1 and 12 actions.";
  else if (!actions.some((action) => action.kind === "assert_text")) errors.actions = "Include at least one Assert text action to record an observable outcome.";
  if (errors.origin || errors.path || errors.actions || Object.keys(errors.fields).length || !actionsSchema.safeParse(actions).success) return { ok: false, errors };
  return { ok: true, plan: buildPlan({ version: 1, origin, path: draft.path, actions }) };
}
