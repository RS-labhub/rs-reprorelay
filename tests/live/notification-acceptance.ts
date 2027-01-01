import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z0-9_]{1,128}$/);
const issueKind = z.enum(["assertion_mismatch", "execution_failed", "cleanup_failed", "lease_expired"]);
const stateChange = z.object({ teamId: id, notificationId: id, read: z.boolean() }).strict();
type StateChange = z.infer<typeof stateChange>;
type DeliveryMode = { mode: "reads" | "preflight" } | { mode: "delivery"; teamId: string; runId: string };

export function deliveryArguments(args: string[], environment: Record<string, string | undefined>): DeliveryMode {
  if (args.length === 0) return { mode: "reads" };
  if (args.length === 1 && args[0] === "--delivery-preflight") return { mode: "preflight" };
  if (args.length === 1 && args[0] === "--delivery" && environment.REPRORELAY_LIVE_NOTIFICATION_DELIVERY_APPROVED === "true") {
    const scope = z.object({ teamId: id, runId: id }).safeParse({ teamId: environment.REPRORELAY_NOTIFICATION_TEAM_ID, runId: environment.REPRORELAY_NOTIFICATION_RUN_ID });
    if (scope.success) return { mode: "delivery", ...scope.data };
  }
  throw new Error("Delivery configuration not authorized");
}

export function notificationWriteGate() {
  let pending: StateChange | undefined;
  let submitted = 0;
  return {
    arm(args: StateChange): void {
      if (pending || submitted >= 2 || !stateChange.safeParse(args).success) throw new Error("Notification write boundary");
      pending = { ...args };
    },
    allow(message: unknown): boolean {
      const expected = pending;
      pending = undefined;
      const result = z.object({ type: z.literal("Mutation"), udfPath: z.literal("notifications:setRead"), args: z.tuple([stateChange]), componentPath: z.never().optional() }).safeParse(message);
      if (!expected || !result.success) return false;
      const [args] = result.data.args;
      if (args.teamId !== expected.teamId || args.notificationId !== expected.notificationId || args.read !== expected.read) return false;
      submitted++;
      return true;
    },
  };
}

const evidenceSchema = z.object({
  teamId: id, runId: id, subjects: z.tuple([z.string().min(1), z.string().min(1)]),
  run: z.object({ _id: id, teamId: id, reportId: id, targetId: id, status: z.enum(["completed", "failed"]), requestedBy: z.string(), approvedBy: z.string(), approvedAt: z.number().finite(), claimedBy: z.string().min(1), completedAt: z.number().finite() }),
  report: z.object({ _id: id, teamId: id, targetId: id, createdBy: z.string() }),
  inspection: z.object({
    run: z.object({ runId: id, teamId: id, status: z.string(), plan: z.object({}), report: z.object({}), target: z.object({}), observation: z.object({ kind: issueKind }) }),
    events: z.array(z.object({ kind: z.string(), actor: z.string(), at: z.number().finite() })),
  }),
  inboxes: z.tuple([z.array(z.object({ id, runId: id, kind: issueKind, recordedAt: z.number().finite(), read: z.boolean() })), z.array(z.object({ id, runId: id, kind: issueKind, recordedAt: z.number().finite(), read: z.boolean() }))]),
});

export function deliveryIssue(input: unknown): { kind: z.infer<typeof issueKind>; notificationIds: [string, string] } {
  const parsed = evidenceSchema.safeParse(input);
  const failed = () => { throw new Error("Real notification delivery prerequisites not met"); };
  if (!parsed.success) return failed();
  const { teamId, runId, subjects, run, report, inspection, inboxes } = parsed.data;
  const kind = inspection.run.observation.kind;
  if (subjects[0] === subjects[1] || run._id !== runId || run.teamId !== teamId || inspection.run.teamId !== teamId || inspection.run.runId !== runId || inspection.run.status !== run.status || report._id !== run.reportId || report.teamId !== teamId || report.targetId !== run.targetId || report.createdBy !== run.requestedBy || run.approvedBy === run.requestedBy || !subjects.includes(run.requestedBy) || !subjects.includes(run.approvedBy)) return failed();
  if ((run.status === "completed") !== (kind === "assertion_mismatch")) return failed();
  const terminalKind = run.status === "completed" ? "run.completed" : kind === "lease_expired" ? "run.expired" : "run.failed";
  const lifecycle = ["run.requested", "run.approved", "run.claimed", terminalKind].map(eventKind => inspection.events.filter(event => event.kind === eventKind));
  if (lifecycle.some(events => events.length !== 1)) return failed();
  const [requested, approved, claimed, terminal] = lifecycle.map(events => events[0]);
  if (requested.actor !== run.requestedBy || approved.actor !== run.approvedBy || approved.at !== run.approvedAt || claimed.actor !== run.claimedBy || terminal.at !== run.completedAt || terminalKind !== "run.expired" && terminal.actor !== run.claimedBy || requested.at > approved.at || approved.at > claimed.at || claimed.at > terminal.at) return failed();
  const entries = inboxes.map(inbox => inbox.filter(entry => entry.runId === runId));
  if (entries.some(items => items.length !== 1 || items[0].kind !== kind || items[0].read || items[0].recordedAt !== run.completedAt) || entries[0][0].id === entries[1][0].id) return failed();
  return { kind, notificationIds: [entries[0][0].id, entries[1][0].id] };
}
