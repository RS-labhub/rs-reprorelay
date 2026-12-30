import { z } from "zod";
import { recordedRunInputSchema } from "./workflow-contracts";

export const PROPOSAL_DRAFT_LIMITS = {
  files: 8, pathLength: 240, fileBytes: 20_000, totalBytes: 40_000, lines: 1000,
} as const;

const encoder = new TextEncoder();
const excludedSegments = new Set(["node_modules", "artifacts", "_generated", "dist", "build"]);

function supportedPath(path: string): boolean {
  if (/[^A-Za-z0-9._/-]/.test(path)) return false;
  return path.split("/").every(segment =>
    segment.length > 0 && segment.length <= 80 && !segment.startsWith(".") && !segment.endsWith(".") &&
    !excludedSegments.has(segment.toLowerCase()) && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(segment),
  );
}

function supportedText(text: string): boolean {
  // Tabs and line endings are preserved. Reject binary controls and unpaired surrogates.
  return !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|\p{Surrogate}/u.test(text);
}

const idSchema = z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/).refine(value => value.trim() === value);
const revisionSchema = z.string().length(40).regex(/^[a-f0-9]{40}$/);
const pathSchema = z.string().min(1).max(PROPOSAL_DRAFT_LIMITS.pathLength).refine(supportedPath);
const textSchema = z.string().max(PROPOSAL_DRAFT_LIMITS.fileBytes).refine(supportedText)
  .refine(value => encoder.encode(value).byteLength <= PROPOSAL_DRAFT_LIMITS.fileBytes);
const binding = { teamId: idSchema, reportId: idSchema, runId: idSchema, baseCommit: revisionSchema };
const fileChangeSchema = z.object({ path: pathSchema, before: textSchema, after: textSchema }).strict();
const draftSchema = z.object({
  version: z.literal(1), ...binding,
  summary: z.string().min(1).max(2000).refine(value => Boolean(value.trim()) && supportedText(value)),
  files: z.array(fileChangeSchema).min(1).max(PROPOSAL_DRAFT_LIMITS.files),
}).strict();
const contextSchema = z.object({
  ...binding,
  evidence: recordedRunInputSchema.refine(value => value.status === "completed"),
  files: z.array(z.object({ path: pathSchema, text: textSchema }).strict()).min(1).max(PROPOSAL_DRAFT_LIMITS.files),
}).strict();

export type ProposalDraft = z.infer<typeof draftSchema>;
export type ProposalDraftContext = z.infer<typeof contextSchema>;

function uniquePaths(paths: string[]): boolean {
  return new Set(paths.map(path => path.toLowerCase())).size === paths.length;
}

function withinBudget(texts: string[]): boolean {
  let bytes = 0;
  let lines = 0;
  for (const text of texts) {
    bytes += encoder.encode(text).byteLength;
    lines += text.split(/\r\n|\r|\n/).length;
    if (bytes > PROPOSAL_DRAFT_LIMITS.totalBytes || lines > PROPOSAL_DRAFT_LIMITS.lines) return false;
  }
  return true;
}

/** Pure, detached text validation, not repository provenance, authorization, approval or patch application. */
export function validateProposalDraft(input: unknown, suppliedContext: unknown): ProposalDraft {
  const draft = draftSchema.safeParse(input);
  const context = contextSchema.safeParse(suppliedContext);
  if (!draft.success || !context.success) throw new Error("INVALID_PROPOSAL_DRAFT");

  const value = draft.data;
  const scope = context.data;
  const matchesContext = value.teamId === scope.teamId && value.reportId === scope.reportId && value.runId === scope.runId && value.baseCommit === scope.baseCommit;
  if (!matchesContext || !uniquePaths(value.files.map(file => file.path)) || !uniquePaths(scope.files.map(file => file.path)) ||
      !withinBudget(value.files.flatMap(file => [file.before, file.after])) || !withinBudget(scope.files.map(file => file.text))) {
    throw new Error("INVALID_PROPOSAL_DRAFT");
  }

  const originals = new Map(scope.files.map(file => [file.path, file.text]));
  for (const file of value.files) {
    if (!originals.has(file.path) || originals.get(file.path) !== file.before || file.before === file.after) throw new Error("INVALID_PROPOSAL_DRAFT");
  }
  return value;
}
