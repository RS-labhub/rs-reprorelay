---
version: 1
slug: "src-components-workspace-capture-screen-tsx"
primary_target: "src/components/workspace/capture-screen.tsx"
related_targets: ["src/components/workspace/report-detail.tsx","src/recorder/target-recorder.ts"]
---

# Reports recorder extension

Mode: Operate, web.
Scope: a dedicated task screen inside the existing Reports workspace, entered explicitly from a saved report.
The operator selected "Use a separate recorder screen linked from the report" on 2027-01-01.
Inherit DESIGN.md, the current workspace shell, shared controls, Hanken Grotesk, neutral themes and structured rows.
Keep the saved report and manual plan editor intact.
Acceptance: current team permissions and target opt-in, explicit workspace and target-tab consent, visible lifecycle, removable steps, manually authored expectations, exact prepared preview, private attachment, interruption disposal, safe pending/uncertain results and no automatic replay.

The local session-history extension lives inside the existing saved report, above manual plan entry, rather than adding a new page or visual direction.
It uses structured metadata rows, explicit step loading, inline ordered review and the existing sharing/deletion confirmation dialog; it renders no video controls for reporter steps.
Acceptance includes current team authorization, independent sharing, missing/unshared/expired/deleted states, uncertain-action locks and disclosed run-snapshot retention.

## Direction contract

**THESIS:** A focused recording task makes collection, review and private saving explicit while the saved report remains unchanged.

**OWN-WORLD:** Preserve the Evidence Workspace's neutral surfaces, black/white primary actions, existing type hierarchy, shared form controls and bounded technical text.

**STORY:** Open Record session from a saved report, consent to click-only capture, use the approved target tab, stop, remove unwanted steps, write expectations, preview and explicitly save a private attachment.

**FIRST VIEWPORT:** A Back to report control and report title lead a single-column task screen; show the exact target, path and capture exclusions above one primary action, then replace setup with persistent status and collection controls, and finally the ordered review form.

**FORM:** seed: none (pinned), user selected "Use a separate recorder screen linked from the report"; extend the current workspace's task forms without replacing its visual system.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

The later replay-video extension keeps this pinned Operate design: separate unchecked consent in plan entry, explicit recording approval in the queue, and private native-video playback in Run details only for validated actual WebM.
Whole-clip review has three attestations and final sharing confirmation; missing, denied, expired, deleted, disconnected and ambiguous states discard the player and obsolete review, with responsive and keyboard acceptance recorded in docs/REPLAY-VIDEO.md.
