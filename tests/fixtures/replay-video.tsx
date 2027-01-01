// Synthetic media workflow only. No authentication, provider, backend or replay execution.
import { useEffect, useState } from "react";
import { ConvexError } from "convex/values";
import type { Id } from "../../convex/_generated/dataModel";
import { ReplayVideoSection, videoMessages, type ReplayVideoData, type ReplayVideoEntry } from "../../src/components/workspace/replay-video";
import { SettingsFeedback, useSettingsAction } from "../../src/components/workspace/settings-feedback";
import type { VisibleMembership } from "../../src/components/workspace/types";

const teamId = "syntheticVideoTeam1" as Id<"teams">;
const runId = "syntheticVideoRun1" as Id<"runs">;
const videoId = "syntheticVideo1" as Id<"replayVideos">;
export function ReplayVideoFixture({ scenario }: { scenario: string }) {
  const [clip, setClip] = useState<{ width: number; height: number; durationMs: number; byteLength: number }>();
  const [role, setRole] = useState<VisibleMembership["role"]>(scenario === "video-viewer" ? "viewer" : scenario === "video-uploader" ? "developer" : "owner");
  const [connected, setConnected] = useState(true);
  const [locked, setLocked] = useState(false);
  const [state, setState] = useState<ReplayVideoEntry["state"]>(scenario === "video-deleted" ? "deleted" : scenario === "video-ingesting" ? "ingesting" : scenario === "video-shared" || scenario === "video-viewer" ? "shared" : "quarantined");
  const [expiresAt, setExpiry] = useState(() => Date.now() + (scenario === "video-expired" ? -1000 : scenario === "video-expires-soon" ? 3000 : 7 * 86400000));
  const [counts, setCounts] = useState({ open: 0, review: 0, share: 0, remove: 0 });
  const [release, setRelease] = useState<() => void>();
  useEffect(() => { let active = true; void fetch("/synthetic-video-metadata.json").then(r => r.json()).then(value => { if (active) setClip(value); }); return () => { active = false; }; }, []);
  const action = useSettingsAction(setLocked, "Replay video records", videoMessages);
  const membership: VisibleMembership = { team: { _id: teamId, _creationTime: 1, createdBy: "user_synthetic", name: "Synthetic video team" }, role };
  const entry: ReplayVideoEntry | null = clip && scenario !== "video-empty" && !(state === "quarantined" && role === "viewer") ? {
    teamId, runId, videoId, reportId: "syntheticVideoReport1" as Id<"reports">, createdAt: expiresAt - 7 * 86400000, expiresAt, sharedAt: state === "shared" ? 1 : null,
    state, ...clip, digest: "a".repeat(64), canRead: state === "quarantined" || state === "shared", canReview: role === "owner" && state === "quarantined", canDelete: state !== "deleted" && role !== "viewer",
  } : null;
  const data: ReplayVideoData = { teamId: scenario === "video-wrong-team" ? "foreign" as Id<"teams"> : teamId, runId, recordingRequested: true, entry };
  return <main className="session-fixture"><h1>Synthetic replay video review</h1><p className="supporting">Synthetic clip and simulated application responses. No stored run or live service.</p><div className="session-fixture-controls"><button type="button" className="button button-secondary" onClick={() => setConnected(false)}>Simulate video connection loss</button><button type="button" className="button button-secondary" onClick={() => setRole("viewer")}>Simulate video role loss</button><button type="button" className="button button-secondary" onClick={() => setExpiry(Date.now() - 1000)}>Simulate video expiry</button><button type="button" className="button button-secondary" onClick={() => setState("deleted")}>Simulate video deletion</button>{release && <button type="button" className="button button-secondary" onClick={release}>Resolve pending video action</button>}</div><output aria-label="Video opens">{counts.open}</output><output aria-label="Video reviews">{counts.review}</output><output aria-label="Video shares">{counts.share}</output><output aria-label="Video deletions">{counts.remove}</output><output aria-label="Video navigation locked">{String(locked)}</output><SettingsFeedback action={action} />
    <ReplayVideoSection key={role} membership={membership} runId={runId} state={scenario === "video-query-error" ? { kind: "error" } : !clip || scenario === "video-loading" ? { kind: "loading" } : { kind: "ready", data }} connected={connected} action={action} actions={{
      beginReview: async () => { setCounts(c => ({ ...c, review: c.review + 1 })); },
      open: async () => {
        setCounts(c => ({ ...c, open: c.open + 1 }));
        if (scenario === "video-denied") throw new ConvexError("FORBIDDEN");
        if (scenario === "video-open-pending") await new Promise<void>(resolve => setRelease(() => resolve));
        if (!entry) throw new Error("VIDEO_UNAVAILABLE");
        return { ...entry, digest: "a".repeat(64), ...(scenario === "video-wrong-content" ? { videoId: "foreign" as Id<"replayVideos"> } : {}) };
      },
      share: async () => { setCounts(c => ({ ...c, share: c.share + 1 })); if (scenario === "video-uncertain") throw new Error("Private raw payload must not appear"); setState("shared"); },
      remove: async () => { setCounts(c => ({ ...c, remove: c.remove + 1 })); if (scenario === "video-delete-pending") await new Promise<void>(resolve => setRelease(() => resolve)); if (scenario === "video-delete-uncertain") throw new Error("Private raw payload must not appear"); setState("deleted"); },
    }} />
    <style>{".session-fixture{max-width:960px;margin-inline:auto;padding:24px}.session-fixture-controls{display:flex;flex-wrap:wrap;gap:12px;margin-block:20px}.session-fixture output{margin-inline-end:8px}"}</style>
  </main>;
}
