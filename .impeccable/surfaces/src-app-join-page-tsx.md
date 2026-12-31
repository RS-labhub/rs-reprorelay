---
version: 1
slug: "src-app-join-page-tsx"
primary_target: "src/app/join/page.tsx"
related_targets: ["src/components/workspace/join-invitation.tsx"]
---

# Join a team

Scope: `/join` and its shared invitation component only; preserve all authentication, private invitation handling and explicit acceptance behavior.
Mode: Operate.
Audience: Invited teammates using a laptop or phone in their normal working environment, with the existing light or dark preference.
Job: Sign in if needed, review a private invitation, confirm the team and role, then open the workspace.
Acceptance: Workspace-consistent neutrals, short engaging copy, an animated illustration, responsive themes, keyboard operation, safe pending and failure states, passing check/build and invitation browser regressions.

## Direction contract

THESIS: The user selected the third layout, Guided handoff, and requested shorter messaging with an animated illustration.

OWN-WORLD: Inherit Hanken Grotesk, neutral canvas and panels, subtle separators, and monochrome actions from the Evidence Workspace without changing the broader design system.

Current refinement: Keep the original SVG team-workspace card animation and centered numbered steps on desktop; the user's latest direction removes both from mobile at 700px and below.
Keep the complete mobile form without an internal scroll area, with larger headings, 24px horizontal padding, 48px controls, 16px input text, 20px to 24px fieldset gaps and the auth pages' exact grain texture.
Use tighter review spacing only where a short screen needs it, and move mobile content closer to the header.
The faded bottom ASCII film spans the viewport width, with uneven sawtooth roofs, a taller review tower, a replay hall and stacks framing the existing navigation report, moving handoff, independent review, replay and recorded evidence.
The user specifically requested factory scenery on this surface while preserving the application's neutral design.
Scatter eight much fainter static ASCII details across the rest of the page, with fully visible right-side details and a small annex completing the skyline's right edge.
Give the mobile form at least 24px outer gutters and fade only its background to 84% opacity toward the bottom, preserving full-opacity controls, text and the auth grain.
Center invitation review below the stable mobile header, visually hide the introductory heading during review, and preserve the complete form on short screens.
The review checkbox and its label use transparent touch highlights while retaining the checked mark and visible keyboard focus.
Scale the scene as one composition so character heads remain below its empty-sky fade, and pan the camera across the story on mobile.
Keep Back to home in the header before and after sign-in, with 44px mobile home and theme targets.
Match the auth brand lockup exactly, including the joined R icon and visible `'s ReproRelay` suffix, and provide the shared theme toggle.
Fit the normal entry, signed-out and review states within supported phone/desktop viewports without page or form scrolling, retaining overflow access for exceptional content and magnification.
Keep the tappable envelope, draggable/keyboard-movable teammate and absence of playback controls; preserve usable overflow for exceptional content and magnification rather than clipping form controls.

STORY: See an illustrative teammate enter a shared workspace, provide an invite, review access and deliberately confirm membership.

FIRST VIEWPORT: A compact brand header above a two-column region, with the title, short introduction, team illustration and concise joining sequence on the left and one invitation task panel on the right; stack on mobile with the primary action visible early.

FORM: Guided handoff, candidate 2 of the grounded seven-structure set, third displayed card; seed:729272712d15f08b.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Motion

Focal moment: A new teammate moves into a schematic shared workspace, then a connection and confirmation appear, once within 3.5 seconds.
Continuity: Keep the form interactive throughout and preserve its position between entry and review.
Feedback: Existing status, error, checkbox and confirmation states remain explicit.
Budget: The desktop foreground SVG settles within 2.2 seconds; a separate decorative ASCII film repeats a 20-second sequence using local text, transforms and screen-state changes, without new dependencies or network assets.
Pause the background while the form has focus, while the page is hidden or while the scene is offscreen.
Reduced motion: Show the complete foreground immediately on desktop and a static reviewed-evidence background scene.

## Constraints

Illustrations contain no real team data, fake activity or simulated connection claims.
Private invitation values remain in memory and are removed from the URL before navigation.
Inspection and acceptance remain explicit; keep exact snapshot review, expiry, session loss and ambiguous-write handling.
Preserve the existing design authority; review inline because the user disallows delegation without an explicit request.
