"use client";

import { useEffect, useRef, type KeyboardEvent, type RefObject, type SyntheticEvent } from "react";

export function useModalDialog({ pending, onCancel, initialFocus }: {
  pending: boolean;
  onCancel: () => void;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    initialFocus?.current?.focus();
    return () => { element?.close(); if (previous?.isConnected) previous.focus(); };
  }, [initialFocus]);

  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (!pending) onCancel();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), a[href], [tabindex='0']");
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  return { ref: dialog, onCancel: handleCancel, onKeyDown: handleKeyDown };
}
