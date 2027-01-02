"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConvexError } from "convex/values";

const messages: Record<string, string> = {
  REPORT_CHANGED: "This report changed after you opened it. Reload and review its current text before saving or deleting. No change was repeated.",
  REPORT_HAS_HISTORY: "This report has linked runs or saved sessions and cannot be deleted. Its history is preserved. You can still edit its title and description.",
  REPORT_DELETION_REVIEW_REQUIRED: "Review this report and confirm deletion before continuing.",
  CAPTURE_CHANGED: "This session changed after review. Previous steps are hidden. Reload and inspect the current attachment before another action.",
  CAPTURE_EXPIRED: "This session's seven-day access deadline passed. Previous steps are hidden. Reload to inspect its retention status.",
  CAPTURE_UNAVAILABLE: "This session's content is unavailable or deleted. Previous steps are hidden. Reload to check the current history.",
  CAPTURE_NOT_SHARED: "A different admin or owner must review and share this private session before it can become a run request.",
  CAPTURE_INSTALLATION_REQUIRED: "Confirm installation on an enabled authorized test app before enabling capture.",
  CAPTURE_CONSENT_REQUIRED: "Explicit capture consent is required. Start a new consented capture.",
  INVALID_CAPTURE_REVIEW: "Review the captured steps and add a valid expected outcome before saving.",
  DELETION_REVIEW_REQUIRED: "Review the empty-team deletion and retained audit history before confirming.",
  DELETION_NAME_REQUIRED: "Type the exact current team name before confirming deletion.",
  TEAM_NOT_EMPTY: "This team is no longer empty. Reload and inspect its retained records. Nothing was deleted and no automatic retry was made.",
  TEAM_DELETED: "This team is already closed for normal use. Reload your active workspaces; retained audit history is separate. No automatic retry was made.",
  LEAVE_REVIEW_REQUIRED: "Review the loss of your own team access before confirming departure.",
  TEAM_CHANGED: "This team changed after review. Reload and inspect the current team before making another change. No automatic retry was made.",
  INVITATION_USED: "Someone joined with this invitation. It must stay in the history.",
  INVALID_INVITATION: "The invitation could not be created. Reload and inspect existing invitations before trying another link.",
  INVITATION_REVIEW_REQUIRED: "Review the exact team and invited role before confirming.",
  INVITATION_UNAVAILABLE: "This invitation is unavailable, expired, revoked or already used, or its issuing owner no longer has authority. Ask a current owner for a new link.",
  INVITATION_LIMIT: "This team has reached its initial limit of 50 stored invitations, including closed invitations.",
  ALREADY_MEMBER: "This account already belongs to the team. Open your workspace instead; no role was changed.",
  TEAM_LIMIT: "This account has reached the initial 20-team limit. Review existing memberships before joining another team.",
  LAST_OWNER: "Keep at least one owner. Add another owner before changing or removing the last one.",
  MEMBER_LIMIT: "This team has reached its 100-member limit. Review existing access first.",
  INVALID_WORKOS_SUBJECT: "Enter a known WorkOS user ID beginning with user_, followed by letters or numbers.",
  INVALID_SUBJECT: "Enter a known WorkOS user ID with no more than 160 characters.",
  INVALID_NAME: "Use a name between 1 and 80 characters.",
  NOT_FOUND: "This record is no longer available. Reload the workspace before making another change.",
  TARGET_EXISTS: "This origin is already registered. Review its existing enabled or disabled target instead.",
  TARGET_LIMIT: "This team has reached its 50-target limit. Review its existing targets.",
  AUTHORIZATION_ATTESTATION_REQUIRED: "Confirm that your team owns or is authorized to test this application.",
  INVALID_TITLE: "Use a report title between 1 and 160 characters.",
  INVALID_DESCRIPTION: "Use a report description between 1 and 4000 characters.",
  INVALID_TARGET: "The selected target is unavailable or disabled. Choose a currently enabled approved target.",
  TARGET_DISABLED: "The report's target is unavailable or disabled. An admin must review it before requesting or approving a plan.",
  INVALID_STATE: "This run changed state. Reload and inspect the current queue before making another decision. No automatic retry was made.",
  INDEPENDENT_APPROVAL_REQUIRED: "A different admin or owner must approve this run. Reload and confirm the requester and your current session.",
  VIDEO_APPROVAL_REQUIRED: "Review the private replay recording choice and explicitly approve it with this exact plan.",
  VIDEO_CONSENT_REQUIRED: "Choose private replay recording and confirm that the target is authorized and safe to record.",
};

export function useSettingsAction(onNavigationLockChange?: (locked: boolean) => void, scope = "Team settings", overrideMessages: Readonly<Record<string, string>> = {}) {
  const lock = useRef(false);
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{ message: string; blocked: boolean; denied: boolean }>();
  const [status, setStatus] = useState("");
  useEffect(() => { active.current = true; return () => { active.current = false; onNavigationLockChange?.(false); }; }, [onNavigationLockChange]);
  async function perform(operation: () => Promise<unknown>, success: string): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    onNavigationLockChange?.(true);
    setPending(true);
    setProblem(undefined);
    setStatus("");
    let blocked = false;
    try {
      await operation();
      if (!active.current) return false;
      setStatus(success);
      return true;
    } catch (error) {
      if (!active.current) return false;
      const code = error instanceof ConvexError && typeof error.data === "string" ? error.data : "";
      const denied = code === "FORBIDDEN" || code === "UNAUTHENTICATED";
      const known = Object.hasOwn(overrideMessages, code) ? overrideMessages[code] : Object.hasOwn(messages, code) ? messages[code] : undefined;
      blocked = denied || !known || ["REPORT_CHANGED", "TEAM_NOT_EMPTY", "TEAM_DELETED", "TEAM_CHANGED", "INVITATION_UNAVAILABLE", "INVALID_INVITATION", "ALREADY_MEMBER", "NOT_FOUND", "TARGET_DISABLED", "INVALID_STATE", "INDEPENDENT_APPROVAL_REQUIRED", "INDEPENDENT_REVIEW_REQUIRED", "EVIDENCE_EXPIRED", "EVIDENCE_UNAVAILABLE", "EVIDENCE_LIMIT", "INVALID_RUN_CONTEXT", "TERMINAL_RUN_REQUIRED", "INVALID_PROPOSAL_CONTEXT", "INVALID_PROPOSAL_RECORD", "PROPOSAL_CHANGED", "CAPTURE_CHANGED", "CAPTURE_EXPIRED", "CAPTURE_UNAVAILABLE", "CAPTURE_NOT_SHARED", "VERIFICATION_CHANGED", "INVALID_VERIFICATION_CONTEXT"].includes(code);
      setProblem({ message: denied ? `Your access could not be confirmed. ${scope} are hidden. Reload and confirm your membership.` : known ?? "The change was not confirmed. It may have been saved. Reload and inspect the current records before making another change. No automatic retry was made.", blocked, denied });
      return false;
    } finally {
      lock.current = blocked;
      if (active.current) { setPending(false); onNavigationLockChange?.(blocked); }
    }
  }
  return { pending, problem, status, disabled: pending || Boolean(problem?.blocked), perform };
}

export function SettingsFeedback({ action }: { action: ReturnType<typeof useSettingsAction> }) {
  return <>
    <p role="status" className="supporting settings-status">{action.status}</p>
    {action.problem && <div role="alert" className="notice notice-danger"><div><p>{action.problem.message}</p>{action.problem.blocked && <a href="/app">Reload workspace</a>}</div></div>}
  </>;
}

export function ConfirmSettingsChange({ title, children, confirmLabel, pending, onConfirm, onCancel, intent = "danger", pendingLabel = "Saving change…", confirmDisabled = false }: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  intent?: "danger" | "primary";
  pendingLabel?: string;
  confirmDisabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    // Opening a native dialog can otherwise focus the first attestation input.
    cancel.current?.focus();
    return () => { element?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={dialog} className="settings-dialog" aria-labelledby="settings-confirm-title" aria-describedby="settings-confirm-detail" aria-busy={pending} onCancel={(event) => { event.preventDefault(); if (!pending) onCancel(); }} onKeyDown={(event) => {
    if (event.key !== "Tab") return;
    const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), a[href], [tabindex='0']");
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }}>
    <h2 id="settings-confirm-title">{title}</h2>
    <div id="settings-confirm-detail" className="confirmation-detail">{children}</div>
    <div className="form-actions"><button ref={cancel} type="button" className="button button-secondary" disabled={pending} onClick={onCancel}>Keep unchanged</button><button type="button" className={`button button-${intent === "primary" ? "primary" : "danger"}`} disabled={pending || confirmDisabled} onClick={onConfirm}>{pending ? pendingLabel : confirmLabel}</button></div>
    {pending && <p role="status" className="supporting">Waiting for confirmation. Do not repeat this change in another window.</p>}
  </dialog>;
}
