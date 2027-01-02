export type WorkspaceLocation = { team: string; section: "overview" | "factory" | "access" | "targets" | "billing" | "reports" | "queue" | "worker" | "runs"; reportId?: string; runId?: string };

const sections = new Set(["factory", "access", "targets", "billing", "reports", "queue", "worker", "runs"]);
const identifier = (value: unknown): string | undefined => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ? value : undefined;

export function parseWorkspaceLocation(query: Record<string, unknown>): WorkspaceLocation {
  const team = identifier(query.team) ?? "";
  const section = typeof query.tab === "string" && sections.has(query.tab) ? query.tab as WorkspaceLocation["section"] : "overview";
  return { team, section, reportId: team && section === "reports" ? identifier(query.report) : undefined, runId: team && (section === "runs" || section === "queue") ? identifier(query.run) : undefined };
}
