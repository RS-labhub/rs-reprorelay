"use client";

import { useEffect, useRef, useState } from "react";
import { can } from "@/lib/domain/permissions";
import { MAX_EVIDENCE_BYTES, prepareEvidencePng } from "@/lib/domain/evidence";
import { MAX_EVIDENCE_MASKS, parseEvidenceMasks, type EvidenceMask, type MaskDraft } from "@/lib/domain/evidence-redaction";
import { decodeEvidenceImage, flattenEvidenceImage, LOCAL_IMAGE_ERROR, paintEvidenceImage } from "@/lib/ui/evidence-image";
import { ConfirmSettingsChange, type useSettingsAction } from "./settings-feedback";
import { RecordedTime } from "./runs-section";
import type { EvidenceBytes, EvidenceEntry, EvidenceListData, ReadState, RunInspectionData, VisibleMembership } from "./types";

export type EvidenceAction = ReturnType<typeof useSettingsAction>;
export type EvidenceActions = {
  upload: (png: ArrayBuffer) => Promise<unknown>;
  read: (evidenceId: EvidenceEntry["evidenceId"]) => Promise<EvidenceBytes>;
  share: (evidenceId: EvidenceEntry["evidenceId"], png: ArrayBuffer) => Promise<unknown>;
  remove: (evidenceId: EvidenceEntry["evidenceId"]) => Promise<unknown>;
};
export const evidenceMessages: Readonly<Record<string, string>> = {
  INVALID_STATE: "This evidence has changed. Reload and review its current status before another decision.",
  EVIDENCE_EXPIRED: "This image's access deadline has passed. It is hidden. Ask an admin or owner to review its deletion status.",
  EVIDENCE_UNAVAILABLE: "The saved image could not be confirmed. It is hidden. Reload, then ask an admin or owner for help if it remains unavailable.",
  INDEPENDENT_REVIEW_REQUIRED: "A different admin or owner must review this upload. Ask a teammate who did not upload the image.",
  EXPLICIT_REVIEW_REQUIRED: "Inspect the flattened copy and explicitly confirm sensitive-data review and sharing with this team.",
  INVALID_EVIDENCE_PNG: "Use a supported RGB/RGBA PNG no larger than 512 KiB. This image was not accepted.",
  EVIDENCE_LIMIT: "This run has reached its limit of 20 uploads. Deleting an image does not free a slot. Return to the evidence list to review existing images.",
  INVALID_RUN_CONTEXT: "The run, report, approved app or plan could not be confirmed. Previous images are hidden. Reload and reopen the run.",
  TERMINAL_RUN_REQUIRED: "Evidence is available only for completed or failed runs. Reload and check the run's status.",
};

function useActive() {
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  return active;
}

export function EvidenceUnavailable() {
  return <div className="settings-empty" role="alert"><h4>Private evidence unavailable</h4><p className="supporting">We couldn’t confirm your access or load the evidence details. Previous images and drafts are hidden. Check your connection and sign-in, then reload.</p><a href="/app">Reload workspace</a></div>;
}

export function EvidenceSection({ membership, runId, state, action, actions }: { membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; state: ReadState<EvidenceListData>; action: EvidenceAction; actions: EvidenceActions }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const invalid = state.kind === "ready" && (state.data.teamId !== membership.team._id || state.data.runId !== runId || state.data.entries.some((entry) => entry.runId !== runId));
  return <section className="report-subsection evidence-section" aria-labelledby="private-evidence-heading">
    <h3 id="private-evidence-heading" tabIndex={-1}>Private evidence</h3>
    <p className="supporting evidence-intro">Manually supplied images are not proof of a worker capture or a verified fix. Loading is explicit and audited; no public file links are created.</p>
    {action.problem?.blocked ? <p className="supporting">Evidence actions are paused and images are hidden because the last request was not confirmed. Reload the workspace to check what was saved before another action. No request was repeated.</p> : state.kind === "error" || invalid ? <EvidenceUnavailable /> : state.kind !== "ready" ? <p role="status" aria-busy="true">Loading evidence details. Images stay private until you choose to open one…</p> : <EvidenceWorkspace key={JSON.stringify(state.data)} membership={membership} runId={runId} data={state.data} now={now} action={action} actions={actions} />}
  </section>;
}

function EvidenceWorkspace({ membership, runId, data, now, action, actions }: { membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; data: EvidenceListData; now: number; action: EvidenceAction; actions: EvidenceActions }) {
  const [selected, setSelected] = useState<EvidenceEntry["evidenceId"]>();
  const [adding, setAdding] = useState(false);
  const current = data.entries.find((entry) => entry.evidenceId === selected);
  const canUpload = data.canUpload && can(membership.role, "evidence:write");
  function back() { if (action.disabled) return; setSelected(undefined); setAdding(false); requestAnimationFrame(() => document.getElementById("private-evidence-heading")?.focus()); }
  return <>
    <div className="settings-toolbar evidence-toolbar"><p className="supporting">Team-only access · Seven-day deadline from upload</p>{selected || adding ? <button type="button" className="button button-secondary" disabled={action.disabled} onClick={back}>Back to evidence</button> : canUpload && <button type="button" className="button button-primary" disabled={action.disabled} onClick={() => setAdding(true)}>Add evidence</button>}</div>
    {adding && canUpload ? <EvidenceUpload key={runId} membership={membership} runId={runId} action={action} upload={actions.upload} /> : selected ? current ? <EvidenceRecord membership={membership} entry={current} now={now} action={action} actions={actions} /> : <p role="status">This evidence is no longer available in your current list. Its previous image is hidden. Return to the evidence list to check available records.</p> : <>
      {data.hasMore && <p role="status" className="supporting queue-window">Only the newest 20 evidence records in this run are shown. Older entries are not in this list; counts are not totals.</p>}
      {!data.entries.length ? <div className="settings-empty"><h4>No evidence available to you</h4><p className="supporting">Only admins, owners and an uploader who is still a developer, admin or owner can view unreviewed uploads. Shared copies appear here after independent review.</p></div> : <ul className="settings-list" aria-label="Run evidence">{data.entries.map((entry) => <li className="settings-row" key={entry.evidenceId}><div className="settings-row-content"><h4>{entry.state === "quarantined" ? "Quarantined image" : entry.state === "shared" ? "Shared reviewed copy" : "Deleted evidence"}</h4><code>{entry.evidenceId}</code><p className="supporting">Manually uploaded{entry.width && entry.height ? ` · ${entry.width} × ${entry.height} pixels` : ""}{entry.byteLength ? ` · ${Math.ceil(entry.byteLength / 1024)} KiB` : ""}</p><p className="supporting">{entry.state === "deleted" ? <>Deleted <RecordedTime value={entry.deletedAt} /></> : <>Access deadline <RecordedTime value={entry.expiresAt} />{entry.expiresAt !== null && now >= entry.expiresAt ? " · Expired" : ""}</>}</p>{entry.canReview && <p className="supporting">You can independently review this image before team sharing.</p>}</div><button type="button" className="button button-secondary" aria-label={`Inspect evidence ${entry.evidenceId}`} disabled={action.disabled} onClick={() => { setSelected(entry.evidenceId); requestAnimationFrame(() => document.getElementById("evidence-record-heading")?.focus()); }}>Inspect evidence</button></li>)}</ul>}
      {!canUpload && <p className="supporting evidence-footnote">Developers, admins and owners can upload up to 20 images per run, including images later deleted. Viewing evidence does not queue or start a run.</p>}
    </>}
  </>;
}

function EvidenceUpload({ membership, runId, action, upload }: { membership: VisibleMembership; runId: RunInspectionData["run"]["runId"]; action: EvidenceAction; upload: EvidenceActions["upload"] }) {
  const [draft, setDraft] = useState<{ png: ArrayBuffer; revision: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attested, setAttested] = useState(false);
  const [inputRevision, setInputRevision] = useState(0);
  const request = useRef(0);
  const active = useActive();
  async function choose(file: File | undefined) {
    const revision = ++request.current;
    setDraft(undefined); setAttested(false); setError("");
    if (!file) return;
    if (file.size > MAX_EVIDENCE_BYTES) { setError(LOCAL_IMAGE_ERROR); return; }
    setBusy(true);
    try {
      const clean = prepareEvidencePng(await file.arrayBuffer());
      const image = await decodeEvidenceImage(clean.png);
      image.close();
      if (active.current && revision === request.current) setDraft({ png: clean.png, revision });
    } catch { if (active.current && revision === request.current) setError(LOCAL_IMAGE_ERROR); }
    finally { if (active.current && revision === request.current) setBusy(false); }
  }
  async function save() {
    if (!draft || !attested || busy || action.disabled) return;
    if (await action.perform(() => upload(draft.png), "Evidence uploaded to quarantine. It is not shared with ordinary team members; a different admin or owner must review it.")) {
      if (!active.current) return;
      setDraft(undefined); setAttested(false); setInputRevision((value) => value + 1);
    }
  }
  return <div className="evidence-upload">
    <h4>Upload to quarantine</h4><p className="supporting">Choose only an image you are authorized to upload. Current admins/owners can inspect quarantined pixels; no sensitive-data detector runs automatically.</p>
    <p className="supporting">Team: <strong>{membership.team.name}</strong> · Run <code className="wrap-identifier">{runId}</code></p>
    <div className="field"><label htmlFor="evidence-file">Local PNG file</label><input key={inputRevision} id="evidence-file" type="file" accept="image/png,.png" disabled={busy || action.disabled} aria-describedby="evidence-file-hint" onChange={(event) => { void choose(event.target.files?.[0]); }} /><p id="evidence-file-hint" className="supporting">Up to 512 KiB, 4096 pixels per dimension and 4,194,304 total pixels; 8-bit RGB/RGBA still PNGs only. Choosing a file prepares it in memory, without uploading.</p></div>
    {busy && <p role="status" aria-busy="true">Checking and decoding the local PNG. Nothing has been uploaded…</p>}
    {error && <p role="alert" className="field-error">{error}</p>}
    {draft && <LocalImagePreview key={draft.revision} png={draft.png} />}
    <label className="attestation queue-attestation"><input type="checkbox" checked={attested} disabled={!draft || busy || action.disabled} onChange={(event) => setAttested(event.target.checked)} /><span>I authorize this upload to {membership.team.name} and understand that current admins/owners can inspect the quarantine. This is not permission for public sharing.</span></label>
    <button type="button" className="button button-primary" disabled={!draft || !attested || busy || action.disabled} onClick={() => { void save(); }}>{action.pending ? "Uploading evidence…" : "Upload to quarantine"}</button>
  </div>;
}

function LocalImagePreview({ png }: { png: ArrayBuffer }) {
  const [image, setImage] = useState<ImageBitmap>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let decoded: ImageBitmap | undefined;
    void decodeEvidenceImage(png).then((value) => { decoded = value; if (active) setImage(value); else value.close(); }, () => { if (active) setFailed(true); });
    return () => { active = false; decoded?.close(); };
  }, [png]);
  return failed ? <p role="alert" className="field-error">{LOCAL_IMAGE_ERROR}</p> : image ? <ImageCanvas image={image} label="Local image preview, not uploaded" /> : <p role="status">Preparing local image preview…</p>;
}

function EvidenceRecord({ membership, entry, now, action, actions }: { membership: VisibleMembership; entry: EvidenceEntry; now: number; action: EvidenceAction; actions: EvidenceActions }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const expired = entry.expiresAt === null || now >= entry.expiresAt;
  const deleteAllowed = entry.canDelete && can(membership.role, "evidence:write");
  return <div className="evidence-record">
    <h4 id="evidence-record-heading" tabIndex={-1}>{entry.state === "shared" ? "Reviewed team copy" : entry.state === "deleted" ? "Deleted evidence record" : "Quarantined review"}</h4><code className="wrap-identifier">{entry.evidenceId}</code>
    <p className="supporting">{entry.state === "deleted" ? "The saved image was deleted. This record retains its history without the image." : <>Access deadline <RecordedTime value={entry.expiresAt} />. Your device&apos;s clock is a guide. Access is checked again whenever you load the image.</>}</p>
    {entry.state === "deleted" ? null : expired ? <p role="status" className="supporting evidence-expired">This image&apos;s access deadline has passed on this device or could not be confirmed. Previous images and review drafts are cleared. No deletion or retry was started.</p> : entry.canRead ? <EvidenceReadSession membership={membership} entry={entry} action={action} actions={actions} /> : <p className="supporting">You cannot open this image with your current access. Ask an admin or owner for help.</p>}
    {deleteAllowed && <div className="form-actions"><button type="button" className="button button-danger-outline" disabled={action.disabled} onClick={() => setConfirmDelete(true)}>Delete stored evidence</button></div>}
    {confirmDelete && <ConfirmSettingsChange title="Delete this stored evidence?" confirmLabel="Confirm evidence deletion" pendingLabel="Deleting evidence…" pending={action.pending} onCancel={() => setConfirmDelete(false)} onConfirm={() => { if (!action.disabled && deleteAllowed) void action.perform(() => actions.remove(entry.evidenceId), "Stored evidence deleted. Its history remains; separate local originals and downloaded copies are not deleted."); }}><p>Team: <strong>{membership.team.name}</strong></p><code>{entry.runId}</code><code>{entry.evidenceId}</code><p>This deletes this stored copy for the team and cannot restore it through the app. It does not delete separate local originals, erase backups, recover downloaded copies, stop a browser or change the run outcome.</p></ConfirmSettingsChange>}
  </div>;
}

function EvidenceReadSession({ membership, entry, action, actions }: { membership: VisibleMembership; entry: EvidenceEntry; action: EvidenceAction; actions: EvidenceActions }) {
  const [loaded, setLoaded] = useState<{ image: ImageBitmap; revision: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bitmap = useRef<ImageBitmap | undefined>(undefined);
  const generation = useRef(0);
  const active = useActive();
  useEffect(() => () => { bitmap.current?.close(); }, []);
  async function load() {
    if (action.disabled || busy || loaded) return;
    const revision = ++generation.current;
    let bytes: EvidenceBytes | undefined;
    const ok = await action.perform(async () => { bytes = await actions.read(entry.evidenceId); }, "Private image received. Your access was checked and this read was recorded; no public link was created.");
    if (!active.current || !ok || !bytes) return;
    setBusy(true); setError("");
    try {
      if (bytes.teamId !== membership.team._id || bytes.runId !== entry.runId || bytes.evidenceId !== entry.evidenceId || bytes.state !== entry.state || bytes.expiresAt !== entry.expiresAt || bytes.expiresAt <= Date.now() || bytes.mimeType !== "image/png" || bytes.source !== "manual") throw new Error();
      const image = await decodeEvidenceImage(bytes.png);
      if (!active.current || revision !== generation.current) { image.close(); return; }
      if (image.width !== entry.width || image.height !== entry.height || bytes.expiresAt <= Date.now()) { image.close(); throw new Error(); }
      bitmap.current = image;
      setLoaded({ image, revision });
    } catch { if (active.current && revision === generation.current) setError("The image could not be confirmed as the current evidence or opened safely. It is hidden. Return to the evidence list, then reload the workspace before opening it again."); }
    finally { if (active.current && revision === generation.current) setBusy(false); }
  }
  function close() { generation.current++; bitmap.current?.close(); bitmap.current = undefined; setLoaded(undefined); setError(""); }
  const reviewAllowed = entry.canReview && can(membership.role, "evidence:review");
  return <>
    {error && <p role="alert" className="field-error">{error}</p>}
    {loaded ? <><div className="settings-toolbar"><p className="supporting">{entry.state === "quarantined" ? "Restricted quarantine: not shared with ordinary peers." : "Shared only with current members of this team."}</p><button type="button" className="button button-secondary" disabled={action.disabled} onClick={close}>Close image</button></div>{reviewAllowed ? <EvidenceMaskEditor key={loaded.revision} image={loaded.image} membership={membership} entry={entry} action={action} share={actions.share} /> : <><ImageCanvas image={loaded.image} label="Private evidence image" />{entry.state === "quarantined" && <p className="supporting evidence-footnote">A different current admin or owner must review and explicitly share this upload. No self-review shortcut is available.</p>}</>}</> : <button type="button" className="button button-secondary" disabled={action.disabled || busy || Boolean(error)} onClick={() => { void load(); }}>{action.pending ? "Loading private image…" : busy ? "Decoding private image…" : "Load private image"}</button>}
    {busy && <p role="status" aria-busy="true">Preparing the private image for display…</p>}
  </>;
}

function ImageCanvas({ image, masks = [], label }: { image: ImageBitmap; masks?: EvidenceMask[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const encoded = JSON.stringify(masks);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    paintEvidenceImage(element, image, JSON.parse(encoded) as EvidenceMask[]);
    return () => { element.width = 0; element.height = 0; };
  }, [image, encoded]);
  return <figure className="evidence-figure"><canvas ref={canvas} role="img" aria-label={label}>Image content is visual. Ask an authorized reviewer for an accessible description without copying sensitive pixels into report text.</canvas><figcaption className="supporting">{label} · {image.width} × {image.height} pixels. Images can contain sensitive information; no automatic detector is running.</figcaption></figure>;
}

function EvidenceMaskEditor({ image, membership, entry, action, share }: { image: ImageBitmap; membership: VisibleMembership; entry: EvidenceEntry; action: EvidenceAction; share: EvidenceActions["share"] }) {
  const [drafts, setDrafts] = useState<(MaskDraft & { id: number })[]>([]);
  const [prepared, setPrepared] = useState<{ png: ArrayBuffer; image: ImageBitmap }>();
  const [reviewed, setReviewed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const generation = useRef(0);
  const preparedImage = useRef<ImageBitmap | undefined>(undefined);
  const active = useActive();
  useEffect(() => () => { preparedImage.current?.close(); }, []);
  const parsed = parseEvidenceMasks(image.width, image.height, drafts);
  const disabled = action.disabled || busy;
  function invalidate() { generation.current++; preparedImage.current?.close(); preparedImage.current = undefined; setPrepared(undefined); setReviewed(false); setConfirm(false); setError(""); }
  function change(id: number, field: keyof MaskDraft, value: string) { if (disabled) return; invalidate(); setDrafts((items) => items.map((draft) => draft.id === id ? { ...draft, [field]: value } : draft)); }
  async function prepare() {
    if (disabled || !parsed.ok) return;
    invalidate();
    const revision = generation.current;
    setBusy(true);
    try {
      const png = await flattenEvidenceImage(image, parsed.masks);
      const flattened = await decodeEvidenceImage(png);
      if (!active.current || generation.current !== revision) { flattened.close(); return; }
      preparedImage.current = flattened;
      setPrepared({ png, image: flattened });
    } catch { if (active.current) setError(LOCAL_IMAGE_ERROR); }
    finally { if (active.current) setBusy(false); }
  }
  return <div className="evidence-editor">
    <div className="evidence-preview"><h4>{prepared ? "Flattened copy for final review" : "Local redaction preview"}</h4><ImageCanvas image={prepared?.image ?? image} masks={prepared ? [] : parsed.ok ? parsed.masks : []} label={prepared ? "Flattened redacted review copy" : "Unshared redaction preview"} /><p className="supporting">Only solid black masks are supported. The final copy combines the image and masks on an opaque white background. It removes original transparency, the pixels covered by masks and extra file information.</p></div>
    <div className="evidence-mask-controls"><h4>Opaque masks</h4><p className="supporting" id="evidence-mask-help">Coordinates use original image pixels, measured from the top-left. A new mask initially covers the entire image; adjust its position and size with the keyboard. Overlap is allowed.</p>
      <button type="button" className="button button-secondary" disabled={disabled || drafts.length >= MAX_EVIDENCE_MASKS} onClick={() => { invalidate(); const id = ++sequence.current; setDrafts((items) => [...items, { id, x: "0", y: "0", width: String(image.width), height: String(image.height) }]); requestAnimationFrame(() => document.getElementById(`mask-${id}-x`)?.focus()); }}>Add opaque mask</button>
      {!drafts.length && <p className="supporting">No masks added. Sharing without masks is allowed only after you inspect and explicitly review the flattened copy as safe for this team.</p>}
      <ol className="evidence-masks" aria-label="Opaque image masks">{drafts.map((draft, index) => <li key={draft.id}><fieldset disabled={disabled} aria-describedby="evidence-mask-help"><legend>Mask {index + 1}</legend><div className="evidence-mask-grid">{(["x", "y", "width", "height"] as const).map((field) => <div className="field" key={field}><label htmlFor={`mask-${draft.id}-${field}`}>{field === "x" ? "X position" : field === "y" ? "Y position" : field === "width" ? "Width" : "Height"}</label><input id={`mask-${draft.id}-${field}`} aria-label={`Mask ${index + 1} ${field}`} type="number" inputMode="numeric" min={field === "x" || field === "y" ? 0 : 1} max={field === "x" || field === "width" ? image.width : image.height} step={1} value={draft[field]} aria-invalid={!parsed.ok} onChange={(event) => change(draft.id, field, event.target.value)} /></div>)}</div><button type="button" className="button button-secondary" aria-label={`Remove mask ${index + 1}`} onClick={() => { invalidate(); setDrafts((items) => items.filter((item) => item.id !== draft.id)); }}>Remove mask</button></fieldset></li>)}</ol>
      {!parsed.ok && <p role="alert" className="field-error">{parsed.message} Invalid masks are not applied, and sharing is disabled.</p>}
      {error && <p role="alert" className="field-error">{error}</p>}
      <button type="button" className="button button-secondary" disabled={disabled || !parsed.ok} onClick={() => { void prepare(); }}>{busy ? "Flattening local copy…" : "Prepare flattened preview"}</button>
      {prepared && <p role="status" className="supporting">Flattened review copy ready in memory. Nothing was uploaded or shared. Any mask edit invalidates this copy and the review checkbox.</p>}
      <label className="attestation queue-attestation"><input type="checkbox" checked={reviewed} disabled={!prepared || disabled} onChange={(event) => setReviewed(event.target.checked)} /><span>I inspected this exact flattened copy for sensitive pixels and authorize sharing it with current members of {membership.team.name}. I am not the uploader.</span></label>
      <button type="button" className="button button-primary" disabled={!prepared || !reviewed || disabled} onClick={() => setConfirm(true)}>Review team sharing</button>
    </div>
    {confirm && prepared && reviewed && <ConfirmSettingsChange title="Share this reviewed copy with the team?" confirmLabel="Confirm team sharing" intent="primary" pendingLabel="Sharing reviewed copy…" pending={action.pending} onCancel={() => setConfirm(false)} onConfirm={() => { if (!action.disabled && reviewed && prepared) void action.perform(() => share(entry.evidenceId, prepared.png), "Reviewed copy shared with current team members. The quarantined original was deleted; the original access deadline was not extended."); }}><p>Team: <strong>{membership.team.name}</strong></p><code>{entry.runId}</code><code>{entry.evidenceId}</code><ImageCanvas image={prepared.image} label="Exact copy to share with the team" /><p>{drafts.length} opaque {drafts.length === 1 ? "mask" : "masks"}. Sharing replaces and deletes the quarantined original, preserves its deadline, and does not create a public link or verify a fix.</p><p>Manual review is your responsibility; the app does not detect all secrets or private information.</p></ConfirmSettingsChange>}
  </div>;
}
