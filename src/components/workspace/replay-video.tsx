"use client";

import { useEffect, useRef, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { ConfirmSettingsChange } from "./settings-feedback";
import type { EvidenceAction } from "./evidence-section";
import type { ReadState, VisibleMembership } from "./types";

export type ReplayVideoData = FunctionReturnType<typeof api.replayVideos.forRun>;
export type ReplayVideoEntry = NonNullable<ReplayVideoData["entry"]>;
export type ReplayVideoOpen = FunctionReturnType<typeof api.replayVideos.open>;
export interface ReplayVideoActions {
  open(): Promise<ReplayVideoOpen>;
  beginReview(): Promise<unknown>;
  share(digest: string): Promise<unknown>;
  remove(): Promise<unknown>;
}
export const videoMessages = {
  VIDEO_UNAVAILABLE: "This replay video is missing, deleted or still being ingested. Reload the run to check its current state.",
  VIDEO_EXPIRED: "This replay video has expired. Its previous frames and review are hidden.",
  VIDEO_CHANGED: "The clip or sharing state changed. Open the current video and review it again.",
  WHOLE_CLIP_REVIEW_REQUIRED: "Watch the complete clip at normal speed before sharing it. Restart the review if playback was interrupted.",
  EXPLICIT_REVIEW_REQUIRED: "Confirm the complete-clip and sensitive-data review before sharing.",
  VIDEO_APPROVAL_REQUIRED: "Review and explicitly approve the requested replay video in Approval queue.",
  VIDEO_CONSENT_REQUIRED: "Choose video recording and confirm that the target is safe to record.",
};

export function ReplayVideoSection({ membership, runId, state, action, actions, connected = true }: { membership: VisibleMembership; runId: ReplayVideoData["runId"]; state: ReadState<ReplayVideoData>; action: EvidenceAction; actions: ReplayVideoActions; connected?: boolean }) {
  if (!connected || action.problem?.denied || action.disabled && !action.pending) return <VideoUnavailable text="Video hidden because your connection or access could not be confirmed. Reload the run before opening it again." />;
  if (state.kind === "error") return <VideoUnavailable text="Replay video data is unavailable. Check your access and reload this run." />;
  if (state.kind !== "ready") return <p role="status" aria-busy="true">Loading private replay video metadata…</p>;
  const data = state.data;
  if (data.teamId !== membership.team._id || data.runId !== runId || data.entry && (data.entry.teamId !== data.teamId || data.entry.runId !== runId)) return <VideoUnavailable text="The replay video does not belong to the selected run and team." />;
  return <section className="report-subsection" aria-labelledby="replay-video-heading"><div className="section-heading"><h3 id="replay-video-heading">Private replay video</h3><p>Actual replay footage is separate from reporter steps and assertion results.</p></div>{!data.entry ? <p className="supporting" role="status">{data.recordingRequested ? "No replay video is available to your current membership. It may not have been recorded or uploaded, or it may still be private in quarantine. Recording consent does not establish that a clip exists." : "Video recording was not requested for this run."}</p> : <VideoRecord key={JSON.stringify([data.entry, membership.role])} entry={data.entry} action={action} actions={actions} />}</section>;
}
function VideoUnavailable({ text }: { text: string }) { return <section className="report-subsection" role="alert"><h3>Private replay video unavailable</h3><p className="supporting">{text}</p></section>; }

function VideoRecord({ entry, action, actions }: { entry: ReplayVideoEntry; action: EvidenceAction; actions: ReplayVideoActions }) {
  const [expired, setExpired] = useState(() => entry.expiresAt <= Date.now());
  const [loaded, setLoaded] = useState<ReplayVideoOpen>();
  const [reviewed, setReviewed] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [share, setShare] = useState(false);
  const [wholeClip, setWholeClip] = useState(false);
  const [confirm, setConfirm] = useState<"share" | "remove">();
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { const timer = setTimeout(() => setExpired(true), Math.max(0, Math.min(2_147_483_647, entry.expiresAt - Date.now()))); return () => clearTimeout(timer); }, [entry.expiresAt]);
  async function open() {
    if (action.disabled || expired || !entry.canRead) return;
    setLoaded(undefined); setWholeClip(false); setReviewed(false); setSensitive(false); setShare(false); setPlaybackFailed(false);
    let descriptor: ReplayVideoOpen | undefined;
    const ok = await action.perform(async () => {
      if (entry.canReview) await actions.beginReview();
      descriptor = await actions.open();
      if (descriptor.teamId !== entry.teamId || descriptor.videoId !== entry.videoId || descriptor.runId !== entry.runId || descriptor.digest !== entry.digest || descriptor.byteLength !== entry.byteLength || descriptor.expiresAt !== entry.expiresAt || !descriptor.canRead) throw new Error("VIDEO_CHANGED");
    }, entry.canReview ? "Whole-clip review opened. Play from the beginning at normal speed." : "Private replay video opened for your current membership.");
    if (active.current && ok && descriptor && descriptor.expiresAt > Date.now()) setLoaded(descriptor);
  }
  async function decide() {
    if (action.disabled || !confirm) return;
    const decision = confirm;
    if (decision === "share" && (!loaded || !entry.canReview || !wholeClip || !reviewed || !sensitive || !share || expired)) return;
    const digest = loaded?.digest;
    setLoaded(undefined); setWholeClip(false); setConfirm(undefined);
    await action.perform(() => decision === "share" ? actions.share(digest!) : actions.remove(), decision === "share" ? "Replay video shared with current team members. The original expiry is unchanged." : "Replay video deleted. Reports, run results and audit history are retained.");
  }
  const available = entry.canRead && !expired && entry.state !== "deleted";
  return <>
    <dl className="queue-context"><div><dt>Sharing</dt><dd>{entry.state === "quarantined" ? "Private quarantine" : entry.state === "shared" ? "Shared with current team members" : entry.state === "ingesting" ? "Ingestion pending validation" : "Deleted"}</dd></div><div><dt>Expires</dt><dd><time dateTime={new Date(entry.expiresAt).toISOString()}>{new Date(entry.expiresAt).toLocaleString()}</time></dd></div>{entry.durationMs !== null && <div><dt>Silent WebM clip</dt><dd>{(entry.durationMs / 1000).toFixed(1)} seconds, {entry.width} × {entry.height}</dd></div>}</dl>
    {expired && entry.state !== "deleted" && <p role="status" className="supporting">This clip has expired. Playback and sharing are unavailable while retention cleanup removes its files.</p>}
    {entry.state === "deleted" && <p role="status" className="supporting">This clip was deleted. Its frames and review state are unavailable.</p>}
    {entry.state === "ingesting" && !expired && <p role="status" className="supporting">Video upload is incomplete or awaiting validation. No playable clip is available yet. An abandoned upload is removed automatically.</p>}
    {available && <p className="supporting">{entry.state === "quarantined" ? "Only the original uploader with current write access and current admins or owners can inspect this clip. A different admin or owner must watch every part before sharing." : "Each playback request checks current team membership and clip access."} Unsafe clips cannot be redacted here. Delete them instead of sharing.</p>}
    <div className="form-actions">{available && !loaded && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={open}>{entry.canReview ? "Start whole-clip review" : "Open private video"}</button>}{loaded && available && <button type="button" className="button button-secondary" disabled={action.disabled} onClick={() => { setLoaded(undefined); setWholeClip(false); setReviewed(false); setSensitive(false); setShare(false); }}>Close video</button>}{entry.canDelete && <button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={() => setConfirm("remove")}>Delete replay video</button>}</div>
    {playbackFailed && <p role="alert" className="supporting">Playback failed or the clip could not be decoded. It may be missing, expired or no longer authorized. Close this view and reload the run before opening it again. No recording or replay was started.</p>}
    {loaded && available && !playbackFailed && <div className="replay-video-review"><PrivateVideoPlayer descriptor={loaded} reviewing={entry.canReview} onComplete={() => setWholeClip(true)} onFailure={() => { setPlaybackFailed(true); setLoaded(undefined); setWholeClip(false); setReviewed(false); setSensitive(false); setShare(false); }} />{entry.canReview && <><p className="supporting" role="status">{wholeClip ? "The whole clip played at normal speed. Confirm the review below before sharing." : "Watch the entire clip at normal speed, with this tab visible. Skipped frames, playback errors or changing speed prevent a complete review."}</p><fieldset disabled={action.disabled || !wholeClip}><label className="attestation"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /><span>I watched the whole clip and am independent of its uploader.</span></label><label className="attestation"><input type="checkbox" checked={sensitive} onChange={e => setSensitive(e.target.checked)} /><span>I checked every part for private or sensitive data and found none.</span></label><label className="attestation"><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /><span>Share this exact clip with current team members until its original expiry.</span></label></fieldset><div className="form-actions"><button type="button" className="button button-primary" disabled={action.disabled || !wholeClip || !reviewed || !sensitive || !share} onClick={() => setConfirm("share")}>Review sharing decision</button></div></>}</div>}
    <p className="supporting">Deleting removes the stored clip and its reviews, with a minimal lifecycle record retained. Reports, run results, copies already delivered to authorized people and provider backups have separate lifecycles.</p>
    {confirm && <ConfirmSettingsChange title={confirm === "share" ? "Share this reviewed replay video?" : "Delete this replay video?"} confirmLabel={confirm === "share" ? "Confirm video sharing" : "Confirm video deletion"} intent={confirm === "share" ? "primary" : "danger"} pending={action.pending} onCancel={() => setConfirm(undefined)} onConfirm={decide}><p>{confirm === "share" ? "Current team members can play this exact independently reviewed clip until its original seven-day deadline. Sharing cannot extend retention." : "Delete all stored parts and the review state for this clip. Reports, immutable run plans, results and audit history remain. Already delivered copies and provider backups cannot be recalled here."}</p></ConfirmSettingsChange>}
  </>;
}

function PrivateVideoPlayer({ descriptor, reviewing, onComplete, onFailure }: { descriptor: ReplayVideoOpen; reviewing: boolean; onComplete: () => void; onFailure: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const elapsed = useRef(0);
  const previous = useRef<{ media: number; wall: number } | undefined>(undefined);
  const invalid = useRef(false);
  useEffect(() => {
    const video = ref.current;
    video?.focus();
    const visibility = () => { if (document.visibilityState !== "visible") { video?.pause(); previous.current = undefined; } };
    document.addEventListener("visibilitychange", visibility);
    return () => { document.removeEventListener("visibilitychange", visibility); video?.pause(); video?.removeAttribute("src"); video?.load(); };
  }, []);
  function track() {
    const video = ref.current; if (!video) return;
    const now = performance.now(); const before = previous.current;
    if (before && !video.seeking && video.playbackRate === 1 && document.visibilityState === "visible") {
      const media = video.currentTime - before.media; const wall = (now - before.wall) / 1000;
      if (media >= 0 && media <= wall + 0.15) elapsed.current += Math.min(media, wall);
    }
    previous.current = { media: video.currentTime, wall: now };
  }
  function ended() {
    const video = ref.current; if (!video || !reviewing) return;
    track(); let through = 0;
    for (let i = 0; i < video.played.length; i++) { if (video.played.start(i) > through + 0.05) return; through = Math.max(through, video.played.end(i)); }
    if (!invalid.current && Number.isFinite(video.duration) && Math.abs(video.duration * 1000 - descriptor.durationMs!) < 350 && through >= video.duration - 0.05 && elapsed.current >= video.duration - 0.2) onComplete();
  }
  return <><video ref={ref} className="replay-video-player" tabIndex={0} aria-label={reviewing ? "Private replay video for whole-clip review" : "Private replay video"} controls preload="metadata" playsInline disablePictureInPicture controlsList="nodownload noremoteplayback" src={`/api/workspace/video?teamId=${encodeURIComponent(descriptor.teamId)}&videoId=${encodeURIComponent(descriptor.videoId)}`} onTimeUpdate={track} onPlay={track} onPause={track} onSeeking={() => { previous.current = undefined; }} onRateChange={() => { if (ref.current?.playbackRate !== 1) invalid.current = true; }} onEnded={ended} onError={onFailure} onLoadedMetadata={() => { const duration = ref.current?.duration; if (!duration || !Number.isFinite(duration) || Math.abs(duration * 1000 - descriptor.durationMs!) >= 350) onFailure(); }} /><p className="supporting">Silent browser video. Page text is not transcribed, and playback does not establish that assertions passed.</p></>;
}
