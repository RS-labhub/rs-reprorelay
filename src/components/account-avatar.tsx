"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar } from "inkfolk/react";
import { z } from "zod";
import { avatarChoiceSchema, avatarNames, defaultAvatar, nextAvatar, type AvatarChoice, type AvatarNames } from "@/lib/domain/avatar";
import { Icon } from "./ui/icon";

const namesSchema = z.object({ name: z.string().max(128), firstName: z.string().max(128), lastName: z.string().max(128) });
const snapshotSchema = z.object({ choice: avatarChoiceSchema, names: namesSchema, sessionId: z.string().min(1) });
const savedSchema = snapshotSchema.omit({ names: true });
const sourceLabels: Record<AvatarChoice["source"], string> = { full: "Based on your full name", first: "Based on your first name", last: "Based on your last name", word: "Based on a word", random: "A random doodle" };
type Status = "loading" | "ready" | "saving" | "unavailable" | "uncertain";
type AvatarContext = { choice: AvatarChoice; saved: AvatarChoice; status: Status; message: string; cycle: () => void; reset: () => void; save: () => Promise<void> };
const AccountAvatarContext = createContext<AvatarContext | null>(null);

export function AccountAvatarProvider({ names: initialNames, sessionId, initialChoice, children }: { names: AvatarNames; sessionId: string; initialChoice?: AvatarChoice; children: ReactNode }) {
  const [names, setNames] = useState(() => avatarNames(initialNames));
  const [choice, setChoice] = useState(() => initialChoice ?? defaultAvatar(initialNames));
  const [saved, setSaved] = useState(choice);
  const [status, setStatus] = useState<Status>("loading");
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  const writing = useRef(false);
  const writeController = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    void (async () => {
      try {
        const response = await fetch("/account/avatar", { cache: "no-store", credentials: "same-origin", redirect: "error", signal: controller.signal });
        if (!response.ok) throw new Error("Unavailable");
        const snapshot = snapshotSchema.parse(await response.json());
        if (snapshot.sessionId !== sessionId) throw new Error("Session changed");
        if (!active || controller.signal.aborted) return;
        setNames(snapshot.names); setChoice(snapshot.choice); setSaved(snapshot.choice); setStatus("ready");
      } catch {
        if (active) setStatus("unavailable");
      } finally { window.clearTimeout(timeout); }
    })();
    return () => { active = false; mounted.current = false; controller.abort(); writeController.current?.abort(); window.clearTimeout(timeout); };
  }, [sessionId]);
  const save = async () => {
    if (status !== "ready" || writing.current) return;
    writing.current = true; setStatus("saving"); setMessage("");
    const submitted = choice;
    const controller = new AbortController();
    writeController.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch("/account/avatar", { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal, headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Account-Session": sessionId }, body: new URLSearchParams(submitted) });
      if (!response.ok) throw new Error("Unconfirmed");
      const result = savedSchema.parse(await response.json());
      if (result.sessionId !== sessionId || result.choice.seed !== submitted.seed || result.choice.source !== submitted.source) throw new Error("Unconfirmed");
      if (!mounted.current || controller.signal.aborted) return;
      setSaved(submitted); setStatus("ready"); setMessage("Picture saved.");
    } catch { if (mounted.current) setStatus("uncertain"); }
    finally { window.clearTimeout(timeout); writing.current = false; }
  };
  return <AccountAvatarContext.Provider value={{ choice, saved, status, message, save,
    cycle: () => { if (status === "ready") { setChoice(current => nextAvatar(current, names, () => crypto.randomUUID())); setMessage(""); } },
    reset: () => { if (status === "ready") { setChoice(defaultAvatar(names)); setMessage(""); } },
  }}>{children}</AccountAvatarContext.Provider>;
}

export function DoodlePicture({ choice, size = 32, alt = "" }: { choice: AvatarChoice; size?: number; alt?: string }) {
  return <Avatar className="doodle-picture" variant="doodle" seed={choice.seed} size={size} shape="circle" motion={false} alt={alt} draggable={false} />;
}

export function AccountPicture({ name }: { name: string }) {
  const avatar = useContext(AccountAvatarContext);
  return <DoodlePicture choice={avatar?.saved ?? defaultAvatar({ name })} />;
}

export function ProfilePictureEditor() {
  const avatar = useContext(AccountAvatarContext);
  if (!avatar) return null;
  const blocked = avatar.status !== "ready";
  const dirty = avatar.choice.seed !== avatar.saved.seed || avatar.choice.source !== avatar.saved.source;
  return <div className="profile-avatar-editor" aria-label="Profile picture">
    <div className="profile-avatar-preview">
      <DoodlePicture choice={avatar.choice} size={112} alt="Your doodle profile picture preview" />
      <button className="button button-secondary profile-avatar-rotate" type="button" aria-label="Rotate profile picture" title="Rotate profile picture" disabled={blocked} onClick={avatar.cycle}><Icon name="refresh" /></button>
    </div>
    <div className="profile-avatar-controls">
      <h3>Profile picture</h3>
      <p className="supporting" aria-live="polite">{sourceLabels[avatar.choice.source]}</p>
      <div className="profile-avatar-actions">
        <button className="button button-secondary" type="button" disabled={blocked} onClick={avatar.reset}>Use full name</button>
        <button className="button button-primary" type="button" disabled={blocked || !dirty} onClick={() => { void avatar.save(); }}>{avatar.status === "saving" ? "Saving picture…" : "Save picture"}</button>
      </div>
      {avatar.status === "loading" ? <p className="supporting" role="status">Loading your picture…</p> : avatar.status === "unavailable" || avatar.status === "uncertain" ? <div role="alert"><p>{avatar.status === "uncertain" ? "The picture change could not be confirmed. Reload to check your saved picture before trying again." : "Your saved picture could not be loaded. Reload to try again."}</p><button className="button button-secondary" type="button" onClick={() => window.location.reload()}>Reload picture</button></div> : <p className="supporting" role="status">{avatar.message || (dirty ? "Preview only. Save to use this picture." : "Cycle through your names, words and random doodles.")}</p>}
    </div>
  </div>;
}
