// Synthetic proposal transport. No repository reads, authentication bypass, backend, files or models.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { ConnectedRuns } from "../../src/components/workspace/connected-runs";
import { ConnectedProposals } from "../../src/components/workspace/connected-proposals";
import { SettingsFeedback, useSettingsAction } from "../../src/components/workspace/settings-feedback";
import { proposalMessages, type ProposalReviewInput } from "../../src/components/workspace/proposals-section";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import { proposalSnapshotKey } from "../../src/lib/domain/proposal-review";
import type { Id } from "../../convex/_generated/dataModel";
import type { ProposalDetailData, ProposalEntry, RunHistoryData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";
import { record } from "./runs";

const teamId = "synthetic_run_team" as Id<"teams">;
const runId = "synthetic_mismatch" as Id<"runs">;
const diff = "diff --git a/src/total.ts b/src/total.ts\n--- a/src/total.ts\n+++ b/src/total.ts\n@@ -1,2 +1,2 @@\n-const discount = quantity * 20;\n+const discount = 20;\n // Synthetic suggestion only.\n+const label = '<b>literal markup</b>';\n";

export function ProposalsFixture({ scenario }: { scenario: string }) {
  const initialRole = scenario === "proposals-viewer" ? "viewer" : scenario === "proposals-developer" ? "developer" : "owner";
  const [memberships, setMemberships] = useState<VisibleMembership[]>([{ team: { _id: teamId, _creationTime: 1, name: "Checkout engineering", createdBy: "user_owner_synthetic" }, role: initialRole }, { team: { _id: "synthetic_other_proposal_team" as Id<"teams">, _creationTime: 1, name: "Platform reliability", createdBy: "user_owner_synthetic" }, role: "developer" }]);
  const [override, setOverride] = useState<WorkspaceState>();
  const [count, setCount] = useState(0);
  const [forbidden, setForbidden] = useState(0);
  const [lastDecision, setLastDecision] = useState("");
  const [transport] = useState(() => {
    let role: VisibleMembership["role"] = initialRole;
    let listState = scenario === "proposals-list-missing" ? "error" : scenario === "proposals-list-loading" ? "loading" : "ready";
    let detailState = scenario === "proposals-detail-missing" ? "error" : scenario === "proposals-detail-loading" ? "loading" : "ready";
    let runState = "ready";
    let hiddenFromWindow = false;
    let writes = 0, badOperations = 0;
    let release: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const cache = new Map<string, unknown>();
    const run = record("synthetic_mismatch", "completed");
    const rows: ProposalDetailData[] = ["synthetic_pending_proposal", "synthetic_own_proposal", "synthetic_accepted_proposal", "synthetic_rejected_proposal", "synthetic_invalid_proposal"].map((id, index) => ({
      proposal: { teamId, runId, proposalId: id as Id<"patchProposals">, status: index === 2 ? "accepted" : index === 3 ? "rejected" : "pending_review", createdAt: Date.UTC(2026, 11, 30, 4), proposedBy: index === 1 ? "user_owner_synthetic" : "user_developer_synthetic", reviewedBy: index === 2 || index === 3 ? "user_admin_synthetic" : null, reviewedAt: index === 2 || index === 3 ? Date.UTC(2026, 11, 30, 4, 5) : null, summary: index === 4 ? null : index === 1 ? "Owner's synthetic suggestion" : "Apply one discount, not one per item", baseCommit: index === 4 ? null : "a".repeat(40), canReview: false, reviewBlock: null, applicationState: "not_applied_by_app" },
      snapshot: index === 4 ? null : { baseCommit: "a".repeat(40), summary: index === 1 ? "Owner's synthetic suggestion" : "Apply one discount, not one per item", diff: scenario === "proposals-controls" ? `${diff}+const visible = 'x\u202ey\u0000';\n` : scenario === "proposals-long" ? `${diff}+${"long_inert_value_".repeat(100)}\n` : diff, reportId: "synthetic_proposal_report" as Id<"reports">, reportTitle: "Synthetic checkout total", reportDescription: "Synthetic assertion mismatch. Literal report markup: <b>not HTML</b>.", targetId: "synthetic_proposal_target" as Id<"targets">, targetName: "Synthetic checkout", targetOrigin: run.run.plan!.origin, targetEnabled: true, plan: run.run.plan!, result: { assertions: run.run.observation.assertions! } },
    }));
    const notify = () => { cache.clear(); for (const listener of listeners) listener(); };
    const entry = (stored: ProposalDetailData): ProposalEntry => {
      const block: ProposalEntry["reviewBlock"] = !stored.snapshot ? "invalid_record" : stored.proposal.status !== "pending_review" ? "already_reviewed" : role !== "owner" && role !== "admin" ? "role" : stored.proposal.proposedBy === "user_owner_synthetic" ? "self" : null;
      return { ...stored.proposal, canReview: block === null, reviewBlock: block };
    };
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: string; runId?: string; status?: string; proposalId?: string }) => ({
        localQueryResult: () => {
          const name = getFunctionName(query), key = `${name}:${JSON.stringify(args)}`;
          if (cache.has(key)) return cache.get(key);
          const state = name === "proposals:forRun" ? listState : name === "proposals:inspect" ? detailState : name === "runs:inspect" ? runState : "ready";
          if (state === "error") throw new Error("Synthetic raw provider payload must not appear");
          if (state === "loading") return undefined;
          let result: unknown;
          if (name === "runs:history") {
            const entries: RunHistoryData["entries"] = args.teamId === teamId && args.status === "completed" ? [{ runId, teamId, status: "completed", requestedAt: run.run.requestedAt, completedAt: run.run.completedAt, reportTitle: run.run.report!.title, targetName: run.run.target!.name, targetOrigin: run.run.target!.origin, observationKind: "assertion_mismatch" }] : [];
            result = { teamId: args.teamId, status: args.status, entries, hasMore: false };
          } else if (name === "runs:inspect") result = run;
           else if (name === "evidence:list") result = { teamId: args.teamId, runId: args.runId, canUpload: role !== "viewer", entries: [], hasMore: false };
           else if (name === "verification:context") result = { teamId: args.teamId, runId: args.runId, sourceRunId: args.runId, source: null, canRequest: false, requestBlock: "invalid_source", entries: [], hasMore: false, comparison: null };
          else if (name === "proposals:forRun") result = { teamId: scenario === "proposals-foreign-list" ? "foreign_team" : args.teamId, runId: args.runId, entries: scenario === "proposals-empty" ? [] : rows.filter((row) => !hiddenFromWindow || row.proposal.proposalId !== "synthetic_pending_proposal").map(entry), hasMore: scenario === "proposals-truncated" };
          else if (name === "proposals:inspect") {
            const stored = rows.find((row) => row.proposal.proposalId === args.proposalId);
            if (!stored) throw new Error("Synthetic missing proposal");
            result = { proposal: { ...entry(stored), teamId: scenario === "proposals-foreign-detail" ? "foreign_team" : teamId }, snapshot: stored.snapshot };
          } else throw new Error("Synthetic transport rejects unknown query");
          cache.set(key, result); return result;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, journal: () => undefined,
      }),
      mutation: async (query: Parameters<typeof getFunctionName>[0], args: ProposalReviewInput) => {
        if (getFunctionName(query) !== "proposals:review") { badOperations++; setForbidden(badOperations); throw new Error("Synthetic transport forbids creation, application, workers and other mutations"); }
        writes++; setCount(writes); setLastDecision(args.decision);
        if (scenario === "proposals-decision-pending") await new Promise<void>((resolve) => { release = resolve; });
        if (scenario === "proposals-decision-denied") throw new ConvexError("FORBIDDEN");
        if (scenario === "proposals-decision-stale") throw new ConvexError("PROPOSAL_CHANGED");
        const stored = rows.find((row) => row.proposal.proposalId === args.proposalId);
        if (!stored || !stored.snapshot || args.teamId !== teamId || args.runId !== runId) throw new ConvexError("NOT_FOUND");
        if (!entry(stored).canReview) throw new ConvexError("INDEPENDENT_REVIEW_REQUIRED");
        if (!args.reviewedAsInert || proposalSnapshotKey(args.expectedSnapshot) !== proposalSnapshotKey(stored.snapshot)) throw new ConvexError("PROPOSAL_CHANGED");
        if (scenario === "proposals-confirmed-no-update") return null;
        stored.proposal = { ...stored.proposal, status: args.decision, reviewedBy: "user_owner_synthetic", reviewedAt: Date.now() };
        notify();
        if (scenario === "proposals-decision-uncertain") throw new Error("Synthetic raw provider payload must not appear");
        return null;
      },
    } as unknown as ConvexReactClient;
    return { client, release: () => release?.(), failList: () => { listState = "error"; notify(); }, failDetail: () => { detailState = "error"; notify(); }, loadDetail: () => { detailState = "loading"; notify(); }, restore: () => { listState = detailState = runState = "ready"; notify(); }, failRun: () => { runState = "error"; notify(); }, hideFromWindow: () => { hiddenFromWindow = true; notify(); }, changeProposal: () => { rows[0].snapshot = { ...rows[0].snapshot!, diff: `${rows[0].snapshot!.diff}\n+const contextChanged = true;` }; notify(); }, changeEvidence: () => { rows[0].snapshot = { ...rows[0].snapshot!, targetEnabled: false }; notify(); }, decideElsewhere: () => { rows[0].proposal = { ...rows[0].proposal, status: "rejected", reviewedBy: "user_admin_synthetic", reviewedAt: Date.now() }; notify(); }, demote: () => { role = "viewer"; notify(); } };
  });
  if (scenario === "proposals-preview") return <><p className="supporting">Isolated synthetic proposal review: mocked records/access, no repository, application or models.</p><ConvexProvider client={transport.client}><ProposalsPreview membership={memberships[0]} /></ConvexProvider></>;
  return <>
    <p className="supporting">Synthetic proposal fixture: mocked memberships, completed run and inert suggestions. No real authentication, repository reads, file changes, models or execution.</p>
    <ConvexProvider client={transport.client}><WorkspaceScreen key={override?.kind ?? "ready"} state={override ?? { kind: "ready", memberships }} accountName="Alex Morgan Rivera" renderSettings={(membership, _section, onNavigationLockChange) => <ConnectedRuns membership={membership} onNavigationLockChange={onNavigationLockChange} />} /></ConvexProvider>
    <aside aria-label="Synthetic proposal controls"><output aria-label="Proposal decisions">{count}</output><output aria-label="Last proposal decision">{lastDecision}</output><output aria-label="Forbidden proposal operations">{forbidden}</output><button onClick={() => transport.release()}>Resolve proposal decision</button><button onClick={() => transport.failList()}>Fail proposal list</button><button onClick={() => transport.failDetail()}>Fail proposal detail</button><button onClick={() => transport.loadDetail()}>Load proposal detail</button><button onClick={() => transport.restore()}>Restore proposal subscriptions</button><button onClick={() => transport.failRun()}>Fail proposal run</button><button onClick={() => transport.changeProposal()}>Change stored proposal</button><button onClick={() => transport.changeEvidence()}>Change proposal evidence</button><button onClick={() => transport.decideElsewhere()}>Decide proposal elsewhere</button><button onClick={() => transport.hideFromWindow()}>Remove proposal from list window</button><button onClick={() => { transport.demote(); setMemberships((items) => items.map((item) => ({ ...item, role: "viewer" }))); }}>Demote proposal role</button><button onClick={() => setMemberships([])}>Remove proposal memberships</button><button onClick={() => setOverride({ kind: "signed_out" })}>Lose proposal session</button><button onClick={() => setOverride({ kind: "unavailable" })}>Lose proposal connection</button></aside>
  </>;
}

function ProposalsPreview({ membership }: { membership: VisibleMembership }) {
  const action = useSettingsAction(undefined, "Proposal review records", proposalMessages);
  return <main style={{ padding: 24 }}><SettingsFeedback action={action} /><ConnectedProposals membership={membership} runId={runId} action={action} /></main>;
}
