import { buildPlan, validateResult, type ReproductionPlan, type RunResult } from "./plan";

export const MAX_PROPOSAL_DIFF = 50_000;
export const MAX_PROPOSAL_LINES = 1000;
export const proposalStatusLabels = { pending_review: "Pending review", accepted: "Accepted, not applied", rejected: "Rejected, not applied" } as const;
export type ProposalSnapshot = {
  baseCommit: string; summary: string; diff: string;
  reportId: string; reportTitle: string; reportDescription: string;
  targetId: string; targetName: string; targetOrigin: string; targetEnabled: boolean;
  plan: ReproductionPlan; result: RunResult;
};

export function validProposalText(value: { baseCommit: string; summary: string; diff: string }): boolean {
  return /^[a-f0-9]{40}$/.test(value.baseCommit) && Boolean(value.summary.trim()) && value.summary.length <= 2000 && Boolean(value.diff.trim()) && value.diff.length <= MAX_PROPOSAL_DIFF && value.diff.split("\n").length <= MAX_PROPOSAL_LINES;
}

// Deterministic semantic comparison only, not a credential, signature or cryptographic attestation.
export function proposalSnapshotKey(value: ProposalSnapshot): string {
  if (!validProposalText(value)) throw new Error("INVALID_PROPOSAL_RECORD");
  const plan = buildPlan(value.plan);
  const result = validateResult(plan, value.result);
  return JSON.stringify([value.baseCommit, value.summary, value.diff, value.reportId, value.reportTitle, value.reportDescription, value.targetId, value.targetName, value.targetOrigin, value.targetEnabled, plan, result]);
}

export function displayProposalText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function proposalDiffLines(diff: string): { text: string; kind: "header" | "added" | "removed" | "context" }[] {
  if (diff.length > MAX_PROPOSAL_DIFF || diff.split("\n").length > MAX_PROPOSAL_LINES) throw new Error("INVALID_PROPOSAL_RECORD");
  return diff.replace(/\r\n/g, "\n").split("\n").map((line) => ({
    text: displayProposalText(line),
    kind: /^(diff |index |---|\+\+\+|@@)/.test(line) ? "header" : line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : "context",
  }));
}
