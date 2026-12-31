// Synthetic browser transport only. Generated PNGs never leave this loopback test fixture.
import { useState } from "react";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { ConnectedRuns } from "../../src/components/workspace/connected-runs";
import { WorkspaceScreen } from "../../src/components/workspace/workspace-screen";
import type { EvidenceEntry, RunHistoryData, VisibleMembership, WorkspaceState } from "../../src/components/workspace/types";
import type { Id } from "../../convex/_generated/dataModel";
import { record } from "./runs";
import { prepareEvidencePng } from "../../src/lib/domain/evidence";
import { ConnectedEvidence } from "../../src/components/workspace/connected-evidence";
import { evidenceMessages } from "../../src/components/workspace/evidence-section";
import { SettingsFeedback, useSettingsAction } from "../../src/components/workspace/settings-feedback";

const teamId = "synthetic_run_team" as Id<"teams">;
const runId = "synthetic_mismatch" as Id<"runs">;

async function syntheticImage(transparent = false): Promise<ArrayBuffer> {
  const canvas = document.createElement("canvas");
  canvas.width = 320; canvas.height = 160;
  const context = canvas.getContext("2d")!;
  if (!transparent) { context.fillStyle = "#E4E4E7"; context.fillRect(0, 0, 320, 160); }
  context.fillStyle = "#27272A"; context.font = "16px sans-serif";
  context.fillText("SYNTHETIC EVIDENCE", 24, 88);
  context.fillText("Example private field", 24, 120);
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/png"));
  canvas.width = 0; canvas.height = 0;
  return blob.arrayBuffer();
}

export function EvidenceFixture({ scenario }: { scenario: string }) {
  const initialRole = scenario === "evidence-viewer" ? "viewer" : scenario === "evidence-developer" ? "developer" : "owner";
  const [memberships, setMemberships] = useState<VisibleMembership[]>([{ team: { _id: teamId, _creationTime: 1, createdBy: "user_operator_synthetic", name: "Checkout engineering" }, role: initialRole }, { team: { _id: "synthetic_other_evidence_team" as Id<"teams">, _creationTime: 1, createdBy: "user_operator_synthetic", name: "Platform reliability" }, role: "developer" }]);
  const [override, setOverride] = useState<WorkspaceState>();
  const [counts, setCounts] = useState({ read: 0, upload: 0, share: 0, remove: 0, forbidden: 0 });
  const [transport] = useState(() => {
    let role: VisibleMembership["role"] = initialRole;
    let listState = scenario === "evidence-list-missing" ? "error" : scenario === "evidence-list-loading" ? "loading" : "ready";
    let detailState = "ready";
    let release: (() => void) | undefined;
    const listeners = new Set<() => void>();
    const cache = new Map<string, unknown>();
    const bytes = new Map<string, ArrayBuffer>();
    const totals = { read: 0, upload: 0, share: 0, remove: 0, forbidden: 0 };
    const expiresAt = scenario === "evidence-expired" ? Date.now() - 1 : scenario === "evidence-expires-soon" ? Date.now() + 8000 : Date.now() + 7 * 86_400_000;
    const metadata = (["synthetic_shared_evidence", "synthetic_quarantine_evidence", "synthetic_own_evidence"] as const).map((id, index) => ({ evidenceId: id as Id<"evidence">, runId, state: index === 0 ? "shared" as const : "quarantined" as const, source: "manual" as const, uploadedAt: Date.now(), expiresAt, width: 320, height: 160, byteLength: 2048, reviewedAt: index === 0 ? Date.now() : null, deletedAt: null, canRead: true, canReview: index === 1, canDelete: true, own: index === 2 }));
    const notify = () => { cache.clear(); for (const listener of listeners) listener(); };
    const data = record("synthetic_mismatch", "completed");
    const client = {
      watchQuery: (query: Parameters<typeof getFunctionName>[0], args: { teamId: string; runId?: string; status?: string }) => ({
        localQueryResult: () => {
          const name = getFunctionName(query);
          const key = `${name}:${JSON.stringify(args)}`;
          if (cache.has(key)) return cache.get(key);
          if (name === "runs:inspect" && detailState !== "ready") { if (detailState === "error") throw new Error("Synthetic raw provider payload must not appear"); return undefined; }
          let result: unknown;
          if (name === "runs:history") {
            const entries: RunHistoryData["entries"] = args.teamId === teamId && args.status === "completed" ? [{ runId, teamId, status: "completed", requestedAt: data.run.requestedAt, completedAt: data.run.completedAt, reportTitle: data.run.report!.title, targetName: data.run.target!.name, targetOrigin: data.run.target!.origin, observationKind: "assertion_mismatch" }] : [];
            result = { teamId: args.teamId, status: args.status, entries, hasMore: false };
          } else if (name === "runs:inspect") result = data;
           else if (name === "proposals:forRun") result = { teamId: args.teamId, runId: args.runId, entries: [], hasMore: false };
           else if (name === "verification:context") result = { teamId: args.teamId, runId: args.runId, sourceRunId: args.runId, source: null, canRequest: false, requestBlock: "invalid_source", entries: [], hasMore: false, comparison: null };
          else if (name === "evidence:list") {
            if (listState === "error") throw new Error("Synthetic raw provider payload must not appear");
            if (listState === "loading") return undefined;
            const manager = role === "owner" || role === "admin";
            const entries: EvidenceEntry[] = metadata.filter((entry) => scenario !== "evidence-empty" && (entry.state === "shared" || manager || (entry.own && role !== "viewer"))).map(({ own, ...entry }) => ({ ...entry, canRead: entry.state !== ("deleted" as string), canReview: entry.state === "quarantined" && manager && !own, canDelete: manager || (own && role !== "viewer") }));
            result = { teamId: scenario === "evidence-foreign-list" ? "foreign_team" : args.teamId, runId: args.runId, canUpload: role !== "viewer", entries, hasMore: scenario === "evidence-truncated" };
          } else throw new Error("Synthetic transport rejects unknown query");
          cache.set(key, result); return result;
        },
        onUpdate: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, journal: () => undefined,
      }),
      mutation: async (query: Parameters<typeof getFunctionName>[0], args: { teamId: string; runId?: string; evidenceId?: string; png?: ArrayBuffer; redactedPng?: ArrayBuffer; reviewedForSensitiveData?: boolean; shareWithTeam?: boolean }) => {
        const name = getFunctionName(query);
        const names: Record<string, "read" | "upload" | "share" | "remove" | undefined> = { "evidence:read": "read", "evidence:upload": "upload", "evidence:reviewAndShare": "share", "evidence:remove": "remove" };
        const operation = names[name];
        if (!operation) { totals.forbidden++; setCounts({ ...totals }); throw new Error("Synthetic transport rejects lifecycle and worker writes"); }
        totals[operation]++; setCounts({ ...totals });
        if (scenario === `evidence-${operation}-pending`) await new Promise<void>((resolve) => { release = resolve; });
        if (scenario === `evidence-${operation}-denied`) throw new ConvexError("FORBIDDEN");
        if (scenario === `evidence-${operation}-uncertain`) throw new Error("Synthetic raw provider payload must not appear");
        if (args.teamId !== teamId) throw new ConvexError("FORBIDDEN");
        const entry = metadata.find((item) => item.evidenceId === args.evidenceId);
        if (operation === "upload") {
          const evidenceId = `synthetic_uploaded_${totals.upload}` as Id<"evidence">;
          const clean = prepareEvidencePng(args.png!);
          bytes.set(evidenceId, args.png!);
          metadata.push({ ...metadata[2], evidenceId, width: clean.width, height: clean.height, byteLength: clean.byteLength, own: true });
          notify(); return evidenceId;
        }
        if (!entry) throw new ConvexError("NOT_FOUND");
        if (operation === "read") return { teamId: scenario === "evidence-foreign-bytes" ? "foreign_team" : teamId, runId, evidenceId: entry.evidenceId, state: entry.state, source: "manual", mimeType: "image/png", expiresAt: entry.expiresAt, png: scenario === "evidence-malformed-bytes" ? new ArrayBuffer(1) : bytes.get(entry.evidenceId) ?? await syntheticImage(scenario === "evidence-transparent") };
        if (operation === "share") {
          if (entry.own || !args.reviewedForSensitiveData || !args.shareWithTeam) throw new ConvexError("INDEPENDENT_REVIEW_REQUIRED");
          bytes.set(entry.evidenceId, args.redactedPng!);
          entry.state = "shared"; entry.reviewedAt = Date.now();
        } else { metadata.splice(metadata.indexOf(entry), 1); bytes.delete(entry.evidenceId); }
        notify(); return null;
      },
    } as unknown as ConvexReactClient;
    return { client, release: () => release?.(), failList: () => { listState = "error"; notify(); }, restore: () => { listState = "ready"; detailState = "ready"; notify(); }, failDetail: () => { detailState = "error"; notify(); }, changeRole: () => { role = "viewer"; notify(); }, replaceRecord: () => { metadata[1].reviewedAt = Date.now(); metadata[1].state = "shared"; notify(); } };
  });
  if (scenario === "evidence-preview") return <><p className="supporting">Isolated synthetic evidence section. Mocked access/storage, no real uploads or execution.</p><ConvexProvider client={transport.client}><EvidencePreview membership={memberships[0]} /></ConvexProvider></>;
  return <>
    <p className="supporting">Synthetic evidence fixture: generated images, mocked memberships and storage. No real account, artifact upload, worker or vendor execution.</p>
    <ConvexProvider client={transport.client}><WorkspaceScreen key={override?.kind ?? "ready"} state={override ?? { kind: "ready", memberships }} accountName="Alex Morgan Rivera" renderSettings={(membership, _section, onNavigationLockChange) => <ConnectedRuns membership={membership} onNavigationLockChange={onNavigationLockChange} />} /></ConvexProvider>
    <aside aria-label="Synthetic evidence controls"><output aria-label="Evidence reads">{counts.read}</output><output aria-label="Evidence uploads">{counts.upload}</output><output aria-label="Evidence shares">{counts.share}</output><output aria-label="Evidence deletions">{counts.remove}</output><output aria-label="Forbidden operations">{counts.forbidden}</output><button onClick={() => transport.release()}>Resolve evidence request</button><button onClick={() => transport.failList()}>Simulate evidence query error</button><button onClick={() => transport.restore()}>Restore evidence subscriptions</button><button onClick={() => transport.failDetail()}>Simulate run query error</button><button onClick={() => transport.replaceRecord()}>Replace evidence context</button><button onClick={() => { transport.changeRole(); setMemberships((items) => items.map((item) => ({ ...item, role: "viewer" }))); }}>Demote evidence role</button><button onClick={() => setMemberships([])}>Remove evidence memberships</button><button onClick={() => setOverride({ kind: "signed_out" })}>Lose evidence session</button><button onClick={() => setOverride({ kind: "unavailable" })}>Lose evidence connection</button></aside>
  </>;
}

function EvidencePreview({ membership }: { membership: VisibleMembership }) {
  const action = useSettingsAction(undefined, "Private evidence records", evidenceMessages);
  return <main style={{ padding: 24 }}><SettingsFeedback action={action} /><ConnectedEvidence membership={membership} runId={runId} action={action} /></main>;
}
