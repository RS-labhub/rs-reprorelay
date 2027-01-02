"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEventHandler } from "react";
import "./otp-input.css";

export type OtpInputProps = {
  id: string;
  name?: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

export function OtpInput({ id, name, value, onValueChange, disabled, autoFocus, onKeyDown, ...accessibility }: OtpInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const restoreCaret = useRef<number | null>(null);
  const [selection, setSelection] = useState({ start: value.length, end: value.length });
  const digits = value.replace(/\D/g, "").slice(0, 6);
  const selectionStart = Math.min(selection.start, digits.length);
  const selectionEnd = Math.min(selection.end, digits.length);
  const activeSlot = selectionEnd - selectionStart === 1 ? selectionStart : Math.min(selectionEnd, 5);

  useLayoutEffect(() => {
    if (restoreCaret.current === null || !input.current) return;
    const caret = Math.min(restoreCaret.current, digits.length);
    input.current.setSelectionRange(caret, caret);
    setSelection({ start: caret, end: caret });
    restoreCaret.current = null;
  }, [digits]);

  function replace(next: string, caret: number) {
    if (next === digits) {
      if (input.current) {
        input.current.value = next;
        input.current.setSelectionRange(caret, caret);
      }
      setSelection({ start: caret, end: caret });
      return;
    }
    restoreCaret.current = caret;
    onValueChange(next);
  }

  return <div className="otp-input" data-disabled={disabled ? "true" : undefined} data-invalid={accessibility["aria-invalid"] ? "true" : undefined}>
    <input
      ref={input} id={id} name={name} className="otp-input-native" type="text" dir="ltr"
      inputMode="numeric" autoComplete="one-time-code" maxLength={6} spellCheck={false}
      value={digits} disabled={disabled} autoFocus={autoFocus} onKeyDown={onKeyDown}
      {...accessibility}
      onChange={event => {
        const raw = event.currentTarget.value;
        const caret = raw.slice(0, event.currentTarget.selectionStart ?? raw.length).replace(/\D/g, "").length;
        replace(raw.replace(/\D/g, "").slice(0, 6), Math.min(caret, 6));
      }}
      onPaste={event => {
        const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        event.preventDefault();
        if (!pasted) return;
        const start = event.currentTarget.selectionStart ?? digits.length;
        const end = event.currentTarget.selectionEnd ?? start;
        const next = pasted.length === 6 ? pasted : `${digits.slice(0, start)}${pasted}${digits.slice(end)}`.slice(0, 6);
        replace(next, pasted.length === 6 ? 6 : Math.min(start + pasted.length, 6));
      }}
      onFocus={event => setSelection({ start: event.currentTarget.selectionStart ?? 0, end: event.currentTarget.selectionEnd ?? 0 })}
      onSelect={event => setSelection({ start: event.currentTarget.selectionStart ?? 0, end: event.currentTarget.selectionEnd ?? 0 })}
      onPointerDown={event => {
        if (event.button !== 0 || disabled) return;
        event.preventDefault();
        const element = event.currentTarget;
        const slots = [...(element.parentElement?.querySelectorAll<HTMLElement>("[data-otp-slot]") ?? [])];
        const distances = slots.map(slot => { const bounds = slot.getBoundingClientRect(); return Math.abs(event.clientX - (bounds.left + bounds.width / 2)); });
        const slot = Math.max(0, distances.indexOf(Math.min(...distances)));
        const start = Math.min(slot, digits.length);
        const end = Math.min(start + 1, digits.length);
        element.focus({ preventScroll: true });
        element.setSelectionRange(start, end);
        setSelection({ start, end });
      }}
    />
    <div className="otp-input-slots" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <span key={index} className="otp-input-slot" data-otp-slot="" data-active={index === activeSlot}>{digits[index] ?? ""}</span>)}</div>
  </div>;
}
