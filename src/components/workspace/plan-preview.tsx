import type { ReproductionPlan } from "@/lib/domain/plan";

export function PlanPreview({ plan }: { plan: ReproductionPlan }) {
  return <div className="plan-preview">
    <dl className="plan-destination"><div><dt>Approved origin</dt><dd><code>{plan.origin}</code></dd></div><div><dt>Navigate to path</dt><dd><code>{plan.path}</code></dd></div></dl>
    <ol className="plan-preview-steps" aria-label="Reviewed plan actions">{plan.actions.map((action, index) => <li key={index}><div className="plan-step-heading"><span className="supporting">Action {index + 1}</span><strong>{action.kind === "click" ? "Click" : "Assert text"}</strong></div><code>{action.selector}</code>{action.kind === "assert_text" && <div className="expected-text"><span className="supporting">Expected text (whitespace preserved)</span><pre>{action.expected}</pre></div>}</li>)}</ol>
  </div>;
}
