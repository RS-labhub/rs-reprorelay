"use client";

import { useRef, useState } from "react";

export function JoinIllustration() {
  const [replay, setReplay] = useState(0);
  const scene = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  function resetTilt() {
    scene.current?.style.setProperty("--join-pointer-x", "0px");
    scene.current?.style.setProperty("--join-pointer-y", "0px");
  }
  function resetDrag() {
    drag.current = undefined;
    if (!scene.current) return;
    scene.current.dataset.dragging = "false";
    scene.current.style.setProperty("--join-drag-x", "0px");
    scene.current.style.setProperty("--join-drag-y", "0px");
  }
  return <div ref={scene} className="join-scene" onPointerMove={event => {
    if (drag.current) return;
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--join-pointer-x", `${((event.clientX - bounds.left) / bounds.width - .5) * 10}px`);
    event.currentTarget.style.setProperty("--join-pointer-y", `${((event.clientY - bounds.top) / bounds.height - .5) * 8}px`);
  }} onPointerLeave={resetTilt}>
    <div className="join-scene-frame">
    <svg key={replay} className="join-illustration" viewBox="10 16 390 240" fill="none" aria-hidden="true" focusable="false">
      <rect className="join-art-subtle" x="102" y="26" width="270" height="192" rx="14" />
      <rect className="join-art-window" x="74" y="44" width="292" height="188" rx="12" />
      <path className="join-art-border" d="M74 89h292" />
      <g className="join-art-ink" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M94 74V59h7a4.5 4.5 0 0 1 0 9h-7m7 0 7 6" /></g>
      <text x="120" y="72" className="join-art-title">Team workspace</text>
      <circle className="join-art-muted-fill" cx="342" cy="67" r="2" /><circle className="join-art-muted-fill" cx="333" cy="67" r="2" />
      <path className="join-art-border" strokeDasharray="3 5" d="M146 143h148" />
      <g className="join-art-person"><circle cx="146" cy="143" r="25" /><circle cx="146" cy="137" r="7" /><path d="M133 157a13 13 0 0 1 26 0" /></g>
      <g className="join-art-person"><circle cx="220" cy="143" r="25" /><circle cx="220" cy="137" r="7" /><path d="M207 157a13 13 0 0 1 26 0" /></g>
      <path className="join-art-connection" pathLength="1" d="M245 143h24" />
      <circle className="join-art-dropzone" cx="294" cy="143" r="34" />
      <g className="join-art-drag-target"><g className="join-art-newcomer"><circle className="join-art-action" cx="294" cy="143" r="25" /><g className="join-art-action-ink" strokeWidth="1.8" strokeLinecap="round"><circle cx="294" cy="137" r="7" /><path d="M281 157a13 13 0 0 1 26 0" /></g></g></g>
      <rect className="join-art-subtle" x="128" y="182" width="36" height="5" rx="2.5" /><rect className="join-art-subtle" x="202" y="182" width="36" height="5" rx="2.5" /><rect className="join-art-subtle" x="276" y="182" width="36" height="5" rx="2.5" />
      <path className="join-art-border" d="M98 210h125m12 0h40" strokeLinecap="round" />
      <g className="join-art-envelope-hover"><g className="join-art-envelope"><rect className="join-art-window" x="28" y="178" width="84" height="58" rx="9" /><path className="join-art-ink" d="m30 183 34 25a10 10 0 0 0 12 0l34-25m-80 48 25-21m55 21-25-21" strokeWidth="1.5" strokeLinejoin="round" /></g></g>
      <g className="join-art-confirmed"><circle className="join-art-window" cx="361" cy="218" r="22" /><path className="join-art-ink" d="m351 218 7 7 13-14" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></g>
    </svg>
    <button type="button" className="join-envelope-target" aria-label="Animate invitation handoff" title="Tap the invitation" onClick={() => setReplay(value => value + 1)} onBlur={resetTilt} />
    <button type="button" className="join-teammate-target" aria-label="Move teammate in illustration" title="Drag this teammate, or use arrow keys. Enter resets the illustration." onPointerDown={event => {
      if (event.button !== 0) return;
      drag.current = { x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
      resetTilt();
      if (scene.current) scene.current.dataset.dragging = "true";
    }} onPointerMove={event => {
      if (!drag.current || !scene.current) return;
      const scale = 390 / scene.current.getBoundingClientRect().width;
      scene.current.style.setProperty("--join-drag-x", `${Math.max(-80, Math.min(65, (event.clientX - drag.current.x) * scale))}px`);
      scene.current.style.setProperty("--join-drag-y", `${Math.max(-50, Math.min(50, (event.clientY - drag.current.y) * scale))}px`);
    }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); resetDrag(); }} onPointerCancel={resetDrag} onLostPointerCapture={resetDrag} onBlur={() => { resetTilt(); resetDrag(); }} onClick={() => { resetDrag(); setReplay(value => value + 1); }} onKeyDown={event => {
      const axis = event.key === "ArrowLeft" || event.key === "ArrowRight" ? "x" : event.key === "ArrowUp" || event.key === "ArrowDown" ? "y" : undefined;
      if (!axis || !scene.current) return;
      event.preventDefault();
      const property = `--join-drag-${axis}`;
      const current = Number.parseFloat(scene.current.style.getPropertyValue(property)) || 0;
      const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -16 : 16;
      scene.current.style.setProperty(property, `${Math.max(-48, Math.min(48, current + step))}px`);
    }} />
    </div>
    <ol className="join-steps" aria-label="How to join"><li><span>1</span>Use your invite</li><li><span>2</span>Review your role</li><li><span>3</span>Join your team</li></ol>
  </div>;
}

export { JoinAsciiBackground } from "./join-ascii-background";
