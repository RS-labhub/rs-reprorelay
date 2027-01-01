"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { AsciiBackground } from "./ascii-background";
import s from "./home.module.css";

const stages = [
  { label: "Report", title: "Describe what went wrong.", text: "Choose an approved application. Write the steps and the result you expected so a teammate can understand the bug.", next: "Review the plan", icon: "report" },
  { label: "Plan", title: "Make the steps repeatable.", text: "Choose a path, add clicks and text checks, then review the exact plan you want to request.", next: "See independent approval", icon: "report" },
  { label: "Approve", title: "A different teammate reviews it.", text: "An admin or owner who did not request the run checks the application, steps and expectations before approving.", next: "Explore browser replay", icon: "shield" },
  { label: "Replay", title: "Replay the approved steps.", text: "Approval queues the plan. A queued request can wait for execution. Saving or approving a plan does not start a browser.", next: "Review the outcomes", icon: "history" },
  { label: "Review", title: "See which expectation matched.", text: "Review recorded assertion outcomes and any available evidence before deciding what to fix. A mismatch is different from a browser execution failure.", next: "Compare a verification run", icon: "info" },
  { label: "Verify", title: "Test the same expectations again.", text: "After your team makes a change, request a new run on an approved fixed path. It needs its own independent approval.", next: "Start the example again", icon: "check" },
] as const;

function OutcomeChart({ verification = false }: { verification?: boolean }) {
  return <figure className={s.chart}>
    <figcaption>{verification ? "Compare the same assertion" : "One recorded assertion"}</figcaption><p>Expected text: <code>Projects</code></p>
    <div className={s.chartRow}><span>Original run</span><div className={s.chartTrack}><span className={s.mismatchBar} /></div><strong>Mismatch</strong></div>
    {verification && <div className={s.chartRow}><span>New run</span><div className={s.chartTrack}><span className={s.matchBar} /></div><strong>Matched</strong></div>}
    <p className={s.chartNote}>Illustrative result. The result says whether this expected text matched; actual page text is not recorded.</p>
  </figure>;
}

function StageDrawing({ index }: { index: number }) {
  if (index >= 4) return <OutcomeChart verification={index === 5} />;
  if (index === 0) return <div className={s.sampleReport}>
    <div className={s.paperHeading}><Icon name="report" /><span>Sample bug report</span></div><h3>Navigation panel does not open</h3>
    <dl><div><dt>Application</dt><dd>Issue tracker</dd></div><div><dt>Steps</dt><dd>Open /issues, then click Menu.</dd></div><div><dt>Expected result</dt><dd>The navigation panel shows Projects.</dd></div></dl>
  </div>;
  if (index === 1) return <div className={s.plan}>
    <h3>Reproduction plan</h3><code>issues.example /issues</code>
    <ol><li><Icon name="history" /><span>Open the approved path</span></li><li><Icon name="arrow" /><span>Click <code>menu</code></span></li><li><Icon name="check" /><span>Check <code>navigation</code> for “Projects”</span></li></ol><p>Fixed snapshot, awaiting independent approval.</p>
  </div>;
  if (index === 2) return <div className={s.approval}>
    <div className={s.people}><span><Icon name="report" />Developer<small>Requested the plan</small></span><Icon name="arrow" /><span><Icon name="shield" />Teammate<small>Reviews independently</small></span></div>
    <div className={s.approvalStamp}><Icon name="shield" /><strong>Plan reviewed</strong><span>Application, steps and expectations</span></div><p>Sample approval. A requester cannot approve their own run.</p>
  </div>;
  return <div className={s.browser}>
    <div className={s.browserBar}><span className={s.browserDots} /><code>issues.example/issues</code></div>
    <div className={s.browserBody}><span className={s.fakeMenu}><Icon name="menu" />Menu</span><div className={s.browserContent}><span /><span /><span /></div><span className={s.cursor}><Icon name="arrow" /></span></div>
    <div className={s.browserResult}><Icon name="info" /><span>Sample check: “Projects” did not match</span></div>
  </div>;
}

function FeatureDrawing({ kind }: { kind: string }) {
  if (kind === "report") return <StageDrawing index={1} />;
  if (kind === "approval") return <StageDrawing index={2} />;
  if (kind === "replay") return <StageDrawing index={3} />;
  if (kind === "verification") return <OutcomeChart verification />;
  if (kind === "evidence") return <div className={s.evidenceDrawing}><div className={s.paperHeading}><Icon name="shield" /><span>Sample private screenshot review</span></div><div className={s.imagePlaceholder}><span>Assigned to <b className={s.redaction}>Example teammate</b></span><span>Navigation <strong>Projects</strong></span><span className={s.imageRule} /></div><p>A reviewer prepares a masked copy before sharing.</p></div>;
  return <div className={s.proposalDrawing}><div className={s.paperHeading}><Icon name="report" /><span>Illustrative stored suggestion</span></div><pre><span>- panel.open = false;</span>{"\n"}<span>+ panel.open = true;</span></pre><p>Accepted means reviewed. Your team applies changes separately.</p></div>;
}

const features = [
  { id: "plan", kind: "report", title: "Start with the bug you saw.", text: "Write steps and expected results against an approved application. Turn the report into a bounded plan with clicks and text checks.", detail: "Manual report entry is available today. Session recording is still planned." },
  { id: "team", kind: "approval", title: "Keep another pair of eyes in the loop.", text: "Owners invite teammates. A different admin or owner reviews the exact plan before it can enter the execution queue.", detail: "Human approval stays explicit. Knowing a team ID never grants access." },
  { id: "replay", kind: "replay", title: "Follow the run from request to result.", text: "Open the exact request from its report, track its status and return to the source report. Execution availability is separate from approval.", detail: "Hosted execution is still in development. This page uses simulated activity." },
  { id: "evidence", kind: "evidence", title: "Review evidence before sharing it.", text: "Inspect private images, cover sensitive details and explicitly confirm the reviewed copy. A different reviewer approves team sharing.", detail: "Current evidence images are manually supplied. Automatic capture and playback remain planned." },
  { id: "proposal", kind: "proposal", title: "Decide what to fix with the record in view.", text: "Review stored suggestions alongside their report and assertion outcomes. Acceptance records a decision and leaves applying the change to your team.", detail: "Automatic suggestions are still planned. Stored proposals remain review artifacts." },
  { id: "verify", kind: "verification", title: "Repeat the test after the change.", text: "Request fresh approval for the fixed path on the same application. Compare the original mismatch with the new assertion outcomes.", detail: "A matched assertion does not establish that a patch was applied or deployed." },
] as const;

function Feature({ feature, position }: { feature: typeof features[number]; position: number }) {
  const element = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { setVisible(entry.isIntersecting); if (entry.isIntersecting) setSeen(true); });
    if (element.current) observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  return <article ref={element} id={feature.id} className={s.feature} data-reverse={position % 2 === 1} data-visible={visible} data-seen={seen}><AsciiBackground variant={position + 1} /><div className={s.featureCopy}><h3>{feature.title}</h3><p>{feature.text}</p><p className={s.featureDetail}>{feature.detail}</p></div><div className={s.featureArt}><FeatureDrawing kind={feature.kind} /></div></article>;
}

export default function Walkthrough({ signedIn = false }: { signedIn?: boolean }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(motion.matches);
    update();
    motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, []);
  const stage = stages[index];
  const entry = <a className={s.primary} href={signedIn ? "/app" : "/sign-up"}>{signedIn ? "Open workspace" : "Create your account"}<Icon name="arrow" /></a>;
  return <div className={s.story} data-playing={playing && !reduced}>
    <section className={s.hero}><AsciiBackground /><div className={s.heroCopy}><h1>Turn a bug report into<br />a repeatable browser test.</h1><p>A developer writes the steps and expected results. A second teammate approves the plan. Your team reviews the recorded outcomes before deciding what to fix.</p><div className={s.actions}>{entry}<a className={s.secondary} href="#flow">Explore the workflow<Icon name="chevronDown" /></a></div><p className={s.development}>In development. Explore a simulated workflow below.</p></div></section>
    <section id="flow" className={s.flow} aria-labelledby="flow-heading">
      <div className={s.sectionHeading}><div><h2 id="flow-heading">Follow one bug through the team.</h2><p>You choose each stage. This example does not run a browser.</p></div><button type="button" className={s.motionButton} aria-pressed={!playing} onClick={() => setPlaying(value => !value)}>{playing ? "Pause background animation" : "Play background animation"}</button></div>
      <div className={s.workflow} role="group" aria-label="Example workflow stages">{stages.map((item, position) => <button type="button" key={item.label} aria-pressed={position === index} onClick={() => setIndex(position)}><Icon name={item.icon} /><span>{item.label}</span>{position < stages.length - 1 && <Icon className={s.connector} name="arrow" />}</button>)}</div>
      <div className={s.stagePanel} key={index}><div className={s.stageCopy}><h3>{stage.title}</h3><p>{stage.text}</p><span className={s.sample}>Simulated example · {index + 1} of {stages.length}</span><div className={s.actions}>{index > 0 && <button type="button" className={s.secondary} onClick={() => setIndex(value => value - 1)}><Icon name="arrowLeft" />Previous</button>}<button type="button" className={s.primary} onClick={() => setIndex(value => (value + 1) % stages.length)}>{stage.next}<Icon name="arrow" /></button></div><p className={s.stageStatus} aria-live="polite">Viewing {stage.label.toLowerCase()}. Advance when you are ready.</p></div><div className={s.drawing}><StageDrawing index={index} /></div></div>
    </section>
    <section className={s.features} aria-labelledby="features-heading"><div className={s.featuresHeading}><h2 id="features-heading">One connected record, from report to review.</h2><p>See how a report, a reviewed plan and recorded results stay connected as your team investigates.</p></div>
      {features.map((feature, position) => <Feature key={feature.id} feature={feature} position={position} />)}
    </section>
    <section className={s.end}><AsciiBackground variant={9} /><div><h2>Give your team a repeatable starting point.</h2><p>Write the report. Review the plan together. Decide from the outcomes.</p><div className={s.actions}>{entry}<a className={s.secondary} href="/join">Join a team</a></div></div></section>
  </div>;
}
