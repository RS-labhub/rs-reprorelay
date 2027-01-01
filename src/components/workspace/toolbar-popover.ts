"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Native top-layer popovers share dismissal and stay inside the visible viewport. */
export function useToolbarPopover(width: number, align: "start" | "end" = "start") {
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const position = useCallback(() => {
    if (!anchor.current || !panel.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const styles = window.getComputedStyle(panel.current);
    const gutter = Number.parseFloat(styles.getPropertyValue("--popover-gutter")) || 16;
    const preferredWidth = Number.parseFloat(styles.getPropertyValue("--popover-width")) || width;
    const size = Math.min(preferredWidth, window.innerWidth - gutter * 2);
    const left = Math.max(gutter, Math.min(align === "end" ? rect.right - size : rect.left, window.innerWidth - size - gutter));
    panel.current.style.setProperty("--popover-left", `${left}px`);
    panel.current.style.setProperty("--popover-top", `${Math.max(16, Math.min(rect.bottom + 8, window.innerHeight - 96))}px`);
  }, [width, align]);
  useEffect(() => {
    if (!open) return;
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); };
  }, [open, position]);
  return { anchor, panel, open, position, onToggle: (event: React.ToggleEvent<HTMLDivElement>) => setOpen(event.newState === "open") };
}
