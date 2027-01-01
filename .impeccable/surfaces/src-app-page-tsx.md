---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: ["src/app/walkthrough.tsx", "src/app/home.module.css"]
---

# First-visit landing page

Mode: Persuade, web, developer-first.
Product truth: R's ReproRelay helps software teams turn a bug report into a repeatable browser test.
A developer writes the steps and expected results, a second teammate approves the plan, and the team reviews the recorded outcomes before deciding what to fix.
Show reporting, independent approval and assessing fixes with equal clarity.
Use a navigation panel failing to open as a general UI bug, not checkout prices.
The visitor explicitly advances every stage of the walkthrough; no automatic stage progression.
Label all sample data and simulated activity, preserve both themes, keyboard access and reduced motion, and do not imply real execution or captured page text.
Inherit the Evidence Workspace visual system and existing authentication destinations.
Final user steering: ASCII is moving background decoration only, with varied section backgrounds; foreground content remains normal product UI.
Preserve the existing landing page's hero, workspace walkthrough and six product examples, refining them within the auth pages' established visual system.
This is a refinement of the incumbent composition; the earlier replacement compositions were rejected.

## Direction contract

**THESIS:** A clear report-to-test story stays in the foreground while quiet ASCII backgrounds make the existing sections feel connected.

**OWN-WORLD:** Inherit the auth pages' neutral themes, Hanken Grotesk, Commit Mono for technical data, 42px desktop display type, 32px section headings, 15px body copy, black/white primary actions and grain texture.

**STORY:** A developer writes steps and expectations, another teammate approves the plan, and the team reviews recorded assertion outcomes before deciding what to fix.

**FIRST VIEWPORT:** Preserve the existing brand/authentication bar, hero and product walkthrough; reduce the old oversized typography to the auth scale and keep background ASCII away from reading surfaces.

**FORM:** Existing composition refinement, retaining hero, workspace preview and six examples; seed:aba24850331c2fc0 was explored but its replacement compositions were rejected by the user.
The user's final direction is “ascii should be just for bg moving animation” and “check the auth pages”.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
