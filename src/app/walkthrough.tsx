"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import s from "./home.module.css";

const stages = [
  { label: "Report", icon: "report", heading: "New report", status: "Draft plan", rows: ["Go to /issues", "Click the Open filter", "Check for “Open issues”"] },
  { label: "Approve", icon: "shield", heading: "Approval queue", status: "Independent review", rows: ["Developer requests a run", "Another admin reviews all 3 steps", "Approved · waiting for a worker"] },
  { label: "Replay", icon: "history", heading: "Run details", status: "Worker started", rows: ["Opened /issues", "Clicked the Open filter", "“Open issues” · mismatch"] },
  { label: "Verify", icon: "check", heading: "Verification", status: "New run approved", rows: ["Opened /fixed/issues", "Clicked the Open filter", "“Open issues” · matched"] },
] as const;

function useVisible<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

function Feature({ id, title, text, children }: { id: string; title: string; text: string; children: ReactNode }) {
  const { ref, visible } = useVisible<HTMLElement>();
  return <article id={id} ref={ref} data-visible={visible}>
    <h3>{title}</h3><p>{text}</p>
    <div className={s.mini} aria-hidden>{children}</div>
  </article>;
}

function Features() {
  return <section className={s.features} aria-labelledby="features-title">
    <h2 id="features-title">Follow one bug from report to fix.</h2>
    <p>Six examples from a team investigating a broken issue filter.</p>
    <div className={s.grid}>
      <Feature id="plan" title="Write a replay plan" text="Choose an approved site. Tell the browser where to go, what to click and which text should appear.">
        <div className={s.plan}>{stages[0].rows.map((row, i) => <div key={row}><code>0{i+1}</code>{row}<Icon name="check" /></div>)}</div>
      </Feature>
      <Feature id="team" title="Review as a team" text="Owners invite teammates. A different admin or owner must approve the developer’s exact plan before it enters the queue.">
        <div className={s.handoff}><span><Icon name="report" />Request</span><i/><span><Icon name="shield" />Review</span><i/><span><Icon name="check" />Queue</span></div>
      </Feature>
      <Feature id="worker" title="Replay the steps" text="An operator starts a worker to run the approved plan. Here the Open filter incorrectly shows closed issues.">
        <div className={s.browser}><code>issues.example/issues</code><div>All <b>Open</b> Closed</div><strong>Closed issues</strong></div>
      </Feature>
      <Feature id="evidence" title="Protect the evidence" text="Keep screenshots private while an independent reviewer masks sensitive details and confirms the copy to share with the team.">
        <div className={s.mask}><small>Screenshot review</small><span>Assigned to <b>Example teammate</b></span><span>Filter <strong>Open</strong></span></div>
      </Feature>
      <Feature id="proposal" title="Review a proposed change" text="Inspect a suggestion alongside the failed check. Accepting it records a decision. Your team applies the change separately.">
        <div className={s.diff}><small>Proposed change</small><code>− filter = &quot;closed&quot;</code><code>+ filter = &quot;open&quot;</code></div>
      </Feature>
      <Feature id="verify" title="Test the fix" text="Request fresh approval for the fixed path on the same site. Compare the original mismatch with the new run’s result.">
        <div className={s.compare}><small>Expected “Open issues”</small><span>Original <b>Mismatch</b></span><span>Fixed path <b>Matched</b></span></div>
      </Feature>
    </div>
  </section>;
}

export default function Walkthrough() {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState(false);
  const [playing, setPlaying] = useState(false);
  const { ref, visible } = useVisible<HTMLElement>();
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPlaying(!motion.matches);
    sync();
    motion.addEventListener("change", sync);
    return () => motion.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!playing || !visible || selected) return;
    const timer = setInterval(() => setIndex(i => (i + 1) % stages.length), 6000);
    return () => clearInterval(timer);
  }, [playing, visible, selected]);
  const stage = stages[index];
  return <div className={s.tour} data-playing={playing}>
    <section id="flow" ref={ref} className={s.frame} aria-label="Example workflow" data-running={playing && visible} data-auto={!selected}>
      <div className={s.toolbar}><span>Example workspace</span> <small>Simulated</small><button onClick={() => { setSelected(false); setPlaying(!playing); }}>{playing ? "Ⅱ Pause animations" : "▶ Play animations"}</button></div>
      <div className={s.window}>
        <div className={s.rail}>{stages.map(({label, icon}, i) => <button key={label} aria-pressed={index === i} onClick={() => { setIndex(i); setSelected(true); }}><Icon name={icon}/>{label}</button>)}</div>
        <div className={s.scene} key={index}>
          <div className={s.title}><h2>{stage.heading}</h2><small>{stage.status}</small></div>
          <div className={s.split} data-stage={index}>
          <div className={s.panel}>
            <div><small>Issue tracker / Filter</small><h3>Open filter shows closed issues</h3></div>
            {stage.rows.map((row, i) => <div key={row} className={s.step}><code>0{i+1}</code>{row}<span className={index === 2 && i === 2 ? s.fail : s.done}>{index === 2 && i === 2 ? "×" : <Icon name="check"/>}</span></div>)}
          </div>
          {index === 1 && <div className={s.review}><Icon name="shield"/><strong>Plan reviewed</strong><span>3 steps · issues.example</span><b>Approved</b></div>}
          {index === 2 && <div className={s.browser}><code>issues.example/issues</code><div>All <b>Open</b> Closed</div><strong>Closed issues</strong></div>}
          {index === 3 && <div className={s.compare}><small>Check results</small><span>Original <b>Mismatch</b></span><span>New run <b>Matched</b></span></div>}
          </div>
        </div>
      </div>
    </section>
    <Features />
  </div>;
}
