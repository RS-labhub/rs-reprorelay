---
name: "R's ReproRelay"
description: "A precise, evidence-first workspace for controlled bug reproduction."
colors:
  canvas: "#FAFAFA"
  surface: "#FFFFFF"
  surface-subtle: "#F4F4F5"
  ink: "#27272A"
  ink-secondary: "#62626B"
  border: "#E4E4E7"
  border-strong: "#A1A1AA"
  action: "#000000"
  action-hover: "#27272A"
  action-ink: "#FFFFFF"
  action-border: "#000000"
  action-soft: "#E4E4E7"
  success: "#267063"
  success-soft: "#EBF5F1"
  navigation: "#F4F4F5"
  navigation-text: "#27272A"
  navigation-muted: "#62626B"
  navigation-border: "#DEDEE3"
  navigation-control-border: "#71717A"
  navigation-selected: "#E4E4E7"
  selected: "#E4E4E7"
  information: "#355C91"
  information-soft: "#EDF3FA"
  warning: "#8A5208"
  warning-soft: "#FFF3DF"
  danger: "#AE3543"
  danger-soft: "#FCEEF0"
  focus: "#4763A7"
  mark: "#27272A"
typography:
  page-title:
    fontFamily: "'Hanken Grotesk', sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  section-title:
    fontFamily: "'Hanken Grotesk', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  record-title:
    fontFamily: "'Hanken Grotesk', sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "'Hanken Grotesk', sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
  label:
    fontFamily: "'Hanken Grotesk', sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: "0em"
  technical:
    fontFamily: "'Commit Mono', monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "0em"
rounded:
  control: "8px"
  panel: "12px"
  dialog: "16px"
spacing:
  micro: "4px"
  tight: "8px"
  control: "12px"
  group: "16px"
  section: "24px"
  region: "32px"
  page: "48px"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.action-ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
    textColor: "{colors.action-ink}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
    height: "40px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
---

# Design System: R's ReproRelay

## Doodle profile pictures

Use locally rendered Ink Folk Doodle faces for account pictures, with the full name as the initial seed and no inferred gender.
Place an icon-only rotate button at the picture's bottom-right corner, with an accessible label, visible keyboard focus and a minimum 44px touch target.
Rotation previews first-name, last-name, word and random variations; Use full name restores the name-based preview, and Save picture explicitly persists the choice.
Keep the sidebar on the saved face until saving succeeds, and require reload after an unconfirmed change.
At compact widths, place the picture above the controls and wrap the actions without horizontal overflow.
Retain the existing neutral surfaces, typography and grain texture throughout the account experience.

## Report detail hierarchy

Report details preserve the approved Evidence Workspace direction and lead with the actual bug title and description, followed by compact target, origin and reported-date metadata.
Omit Back to reports as requested on 2027-01-02; the Reports navigation item returns to the list, while unsaved report forms retain Discard draft.
Use the 24px record-title step for the saved bug title so it leads supporting section headings without competing with the workspace page title.
Keep the complete report identifier in a native disclosure, and provide in-page links to the reproduction plan, saved sessions and run requests.
Show the report journey as a compact ordered list: prepare steps, request independent approval, then inspect the run and available results; this explains the workflow and does not claim completed stages.
Group the recorder entry with its setup status and requirements; use Set up recording when the target capture flag is absent or false, and Record session when enabled, without equating configuration with installation or connection.
Keep manual plan entry before session history and explain that it needs existing Test IDs but does not need the recorder script.
When recording is disabled, explain the website maintainer's installation and Test ID work, followed by explicit admin/owner enablement, and open the technical setup disclosure for eligible maintainers.
Keep Use manual steps available from setup and unavailable states, returning focus to Reproduction plan; keep normal Back to report focused on the entry control.
Use one consistent recorder checkbox layout for consent, review and installation: a fixed-size checkbox, a 12px gap and a separate wrapping text span aligned at the first line, with the complete label acting as a minimum 44px target.
Within plan entry, show the path and ordered actions before optional replay-video consent, preserving all privacy attestations and approval requirements.
Run requests expose status, date and Open run together, with saved plan details available on demand; lifecycle status alone never establishes a verified fix.
At narrow widths, metadata and action groups wrap in document order and all controls remain reachable by keyboard.
Missing capture functions, denied queries and disconnected capture transport discard local capture state and expose Back to report without showing provider payloads.
Place Edit report beside the bug title for developers, admins and owners; it opens labeled title and description fields inline with Save changes and Cancel editing.
Use the existing report form controls, bounds and literal-text rendering; a changed report snapshot disposes obsolete edit and deletion review state.
Place Delete report after run requests, using the shared destructive confirmation dialog, initially focused on Keep unchanged.
The user selected deletion only when no runs or saved sessions are linked on 2027-01-02; explain unavailable deletion while retaining Edit report, and count retained session/video history as a link.
After confirmed deletion, return to the existing Reports list and focus its heading without reintroducing Back to reports.

## Approval detail navigation

Keep Back to queue and View run details together in a left-aligned wrapping action row above the immutable-plan guidance.
Separate navigation from the reviewed plan with the existing section divider and deliberate spacing; approval and cancellation remain below the reviewed content.
View run details opens the exact selected request, including one that leaves the bounded queue window, and respects pending and uncertain decision locks.

## Product-name lockup

The R app mark supplies the first letter of `R's ReproRelay`, so adjacent visible brand text must read only `'s ReproRelay`, matching `src/app/auth/account-page.tsx`.
Keep the full name accessible with a screen-reader-only R or an accessible label; use the full product name in text without the mark.
The product spelling is ReproRelay, not ReproReplay.

## Authority and implementation status

The user supplied the Evidence Workspace direction on 2026-12-29, then explicitly rejected forest-green navigation/buttons and the subsequent saffron experiment.
The latest correction preserves the operational layout and fonts: restore the team selector above navigation, match popup and trigger widths, use black primary buttons in light mode and white primary buttons in dark mode, and match the supplied Appwrite reference's near-black neutral surfaces, subtle separators, and muted gray text.
The reference informs the dark surface hierarchy only, not its pink branding, marketing composition, or gradients.
Light navigation uses soft neutral gray, dark navigation uses charcoal, and the selected team's database-backed role appears beside the full account name on one line.
This is a refinement of the existing workspace, not a new concept or approval of earlier random directions.
The desktop composition remains a 232px navigation column and a flexible workspace with structured rows, real membership context, and one clear task action.
This document specifies intended behavior; component descriptions do not establish implementation, connection, reproduction, or live-service verification.
Implementation evidence belongs in `TODO.md` and `hackathon.md`.

## Overview

**Creative North Star: The Evidence Workspace.**

ReproRelay feels like a well-organized workspace where a small software team can inspect a report, understand exactly what is approved, and review what actually happened.
Its character comes from neutral navigation, quiet light or charcoal surfaces, Hanken Grotesk, and disciplined information layout, not decorative machinery or simulated terminals.
Developers are the primary audience, with owner, admin, and viewer tasks supported through database-backed permissions.
The primary operating scene is a developer at a laptop or desktop, switching between a report, a browser replay, and a teammate's review.
Light mode supports long reading and screenshot inspection; dark mode uses layered neutral charcoal rather than black or navy, with the same hierarchy and readable semantic colors.

- Compact, readable information rather than oversized headings and empty cards.
- One obvious primary action for the current task.
- Explicit human approval before side effects.
- Status labels that describe evidence, not optimism.
- Restrained motion that explains change.

The selected-team Overview leads with the role-appropriate next action, followed by Needs attention and Recent reports in two columns on wide desktops and a single column below 1200px.
Use 24px between the action, activity and team-context regions, preserving the primary action in the first viewport on narrow screens.
Team details and the complete permissions table remain fully expanded, with no collapse control, as requested on 2026-12-31.
Keep full team IDs copyable and place Team actions after the permissions table; issue history bounds and additional run metadata may use their own native disclosures.
Owners rename the team through a pencil icon beside its name, opening an inline field with Save name and Cancel, without a dialog.
The pencil retains the accessible name Rename team and a visible keyboard focus indicator; other roles read the name without editing controls.
Overview shows at most five issues in a keyboard-focusable list capped at 28rem, with native vertical scrolling and visible guidance for the larger bounded history in Runs.
Run details lead with a named Run outcome region and unmet expectations, preserving approved step numbers and literal expected-text whitespace before evidence, technical identifiers and the lifecycle timeline.
Use the existing structured rows and semantic status colors; absent observed text, click results, failure locations and images in assertion results explicitly read Not recorded, and separately supplied private images retain their existing access and explicit-open controls.

**Signature interaction: Review alignment.**
Plans, assertion outcomes, and later verification comparisons align by step and assertion rather than decorative cards.
The same action or assertion retains its position and identifier across plan and evidence views.
This continuity must use real related records, not fabricated activity or animated progress.
It is a future review-surface requirement, not permission to invent records in the initial team shell.

## Colors

The frontmatter records the current light palette, replacing the rejected forest-green and saffron values.
Canvas is the application background, surface is the work area, and surface-subtle groups read-only regions and table headers.
Light mode uses a near-white canvas, white panels, and the sidebar's neutral-gray family for subtle surfaces, text, borders, and selection; do not tint ordinary workspace surfaces blue.
Retain semantic information and keyboard focus colors, monochrome primary actions, and the existing dark theme.
Ink and secondary ink carry text; neutral navigation uses navigation-text and navigation-muted.
Monochrome action identifies primary actions, action-hover their hover state, and selected identifies the active row or scope.
Navigation-selected, navigation-border, and navigation-control-border keep the rail, selected destination, dropdown, and account separator independent of content surfaces.
Focus uses information blue.

- Information uses information text on information-soft.
- Warning or awaiting review uses warning text on warning-soft.
- Infrastructure failure, destructive action, or denial uses danger text on danger-soft.
- Successful assertions or explicitly verified outcomes use success text on success-soft; green is reserved for semantic success, never navigation or primary buttons.

A completed run is not automatically a successful assertion or verified fix.
Show lifecycle and assertion outcome separately, such as “Completed” with “Assertion mismatch.”
Every colored state needs a visible text label and, where useful, a consistent icon.
Do not rely on red versus green alone.
Validate rendered pairs: normal text needs 4.5:1, large text and meaningful UI boundaries need 3:1, and subtle borders cannot be the only control affordance.
Do not introduce gradients, glowing accents, or arbitrary badge colors.
Where the supplied border tokens fail control-boundary contrast, use secondary ink for that boundary rather than invent a color.

### Dark theme

The first visit follows the operating-system preference; the visible theme toggle stores only `light` or `dark` in local browser preferences.
Apply the saved theme before paint, synchronize open tabs, and keep the toggle usable when preference storage is unavailable.
Do not store names, team IDs, credentials, or selection in theme preferences.

| Role | Dark value |
| --- | --- |
| Canvas | `#19191C` |
| Surface | `#1E1E21` |
| Subtle surface | `#252528` |
| Ink / secondary ink | `#FAFAFA` / `#A1A1AA` |
| Border / strong border | `#303033` / `#66666F` |
| Navigation / text / muted | `#19191C` / `#FAFAFA` / `#A1A1AA` |
| Navigation border / control border / selected | `#303033` / `#7A7A85` / `#2B2B30` |
| Action / hover / ink / border | `#FFFFFF` / `#E4E4E7` / `#18181B` / `#FFFFFF` |
| Action soft / selected | `#2B2B30` / `#2B2B30` |
| Information / soft | `#ABC6F5` / `#293B53` |
| Success / soft | `#9BD7C9` / `#294238` |
| Warning / soft | `#F1CF8D` / `#3F3526` |
| Danger / soft | `#FFBAC4` / `#482F3A` |
| Focus / mark | `#B4CAFF` / `#F4F4F5` |

Do not mechanically invert light values or introduce pure-black page/panel backgrounds.

## Typography

Use Hanken Grotesk for titles, navigation, tables, forms, and body copy, at weights 400 and 600.
Use Commit Mono at weight 400 only for team/run IDs, selectors, commit hashes, pairing phrases, and code.
Verify upstream sources and licenses, self-host WOFF2 files, use `font-display: swap`, and make no remote font requests from authenticated screens.

| Role | Size | Weight | Line height |
| --- | --- | --- | --- |
| Page title | 32px (26px mobile, 20px at 360px and below) | 600 | 1.2 (1.25 mobile) |
| Section title | 18px | 600 | 1.4 |
| Body | 15px | 400 | 1.6 |
| Table content | 14px | 400 | 1.5 |
| Control label | 13px | 600 | 1.45 |
| Supporting text | 13px | 400 | 1.5 |
| Compact account role / option description | 12px | 400 | 1.5 |
| Technical value | 13px | 400 | 1.6 |

The root rem base is 16px, not a separate displayed text style; 14px table/navigation labels and the 26px/20px narrow-screen page titles are intentional documented steps.
Compact 12px role labels supplement the primary account or option name and retain at least 4.5:1 contrast.
Use sentence case, not all-caps headings or tracked microcopy.
Use tabular numerals for elapsed time, counts, and aligned numeric columns.
Keep long descriptions within 65 to 75 characters per line and allow important titles to wrap.

## Layout

Desktop navigation is 232px and contains implemented product destinations, appearance controls, and account access.
The desktop sidebar, mobile navigation drawer and workspace topbar reuse `/textures/grain.svg` at 160px with 32% opacity and an isolated overlay blend behind content, matching the auth texture in both themes.
Team switching is a compact, full-rail-width control under the brand and above the Workspaces link, not beside Sign out.
Workspaces clears the selected team and returns to the list; selected workspaces also show an All workspaces back control, with keyboard focus returned to the main heading.
Returning to the list clears team-specific content, role, and copy feedback, without changing memberships or starting any execution.
Pending or uncertain team creation keeps navigation locked until creation succeeds or the user explicitly reloads to reconcile the result.
Do not render unimplemented destinations as working links.
Use real teams and honest loading, empty, denied, and disconnected states; configuration presence is not proof of connection.
The workspace starts with its title, contextual description if needed, and the task's primary action.
Avoid a redundant global header above the page header.

- Main padding: 32px desktop, 24px intermediate, 16px narrow.
- Related sections: 24px apart; distinct regions: 32px to 48px apart.
- Closely group labels, helper copy, and inputs.
- Use tables or structured lists, not repeated summary-card grids.
- Use at most one containing panel per task, never cards inside cards.
- Constrain long forms to about 680px; let evidence comparisons use available width.

At 1200px and wider, keep persistent navigation and allow related evidence/context side by side.
At 768px to 1199px, collapse secondary regions before squeezing primary content.
Below 768px, use an accessible navigation drawer and a single content column.
Keep the Create team action in the title's row on mobile and the description on a full-width row below, with a compact 20px title at 360px and below to preserve the action at 320px.
The mobile Navigation trigger has no border, and the drawer's icon-only Close navigation control sits right of the app title with an accessible name and a 44px touch target.
Keep IDs fully available using wrapping or contained code scrolling.
Preserve table semantics with contained scrolling when columns cannot stack sensibly.
Never hide primary actions until hover.

## Elevation & Depth

Keep surfaces flat, grouped by tone, space, and complete 1px borders.
Popover shadow: `0 8px 24px rgba(26, 36, 52, 0.12)`.
Dialog shadow: `0 20px 56px rgba(36, 39, 53, 0.16)`.
The navigation drawer backdrop uses `rgba(36, 39, 53, 0.4)` only as a dimming overlay, not as a page or panel surface.

- Hover and pressed changes: 120ms.
- Selection changes: 160ms.
- Drawers and dialogs: 200ms.
- Easing: `cubic-bezier(0.22, 1, 0.36, 1)`.
- Small entrances: at most 4px, with content visible by default.

Honor reduced motion, preserve focus and review alignment, avoid staggered dashboard reveals, and never imply server success before confirmation.
Do not animate ordinary table refreshes in a way that disrupts reading or focus.
No glassmorphism, halos, hard shadows, decorative blur, theatrical transitions, or scroll-linked effects.

## Shapes

Use 8px control, 12px panel, and 16px dialog radii, with a visible 2px focus outline offset 2px.
Reserve pills for compact status labels, not every control.
Use one consistent icon family; icons supplement labels, never emoji or unrelated Unicode icons.

## Components

Buttons need clear verbs, stable dimensions, and one primary emphasis per task.
Desktop controls have a 40px minimum height and touch layouts at least 44px targets.
Use black with white text for light-mode primary actions and white with dark text for dark-mode primary actions, the current theme's surface and a visible boundary for secondary actions, and danger for destructive actions.
Pending actions show readable progress, prevent duplicate submission, and do not use opacity as the only disabled cue.
Omit unavailable permission actions or explain why they are unavailable.

Consequence-confirmation dialogs explicitly focus the safe Keep unchanged action after the native dialog opens, including dialogs with an earlier attestation input.
Checkboxes start unchecked, Tab and Shift+Tab include all enabled controls, and idle cancellation restores the invoking control's focus.
Pending confirmations cannot be dismissed or submitted again; focus behavior is locally tested, not proof of backend authorization.

Labels stay visible above controls; helpers explain constraints before submission.
Errors appear next to their field and in an accessible summary when multiple fields fail.
Team selection shows the real name, database-backed role, and complete team ID.
The compact top-of-rail menu shows team names and roles; the selected team's complete ID remains available in Team context rather than inflating every option.
Never treat a viewer as eligible for execution pairing or preselect an arbitrary first team for security-sensitive approval.

### Team invitation entry

The join page retains the selected Guided handoff layout with the original interactive workspace card and centered joining steps on desktop.
At 700px and below, hide the foreground card and all three steps, preserve larger form headings and show the complete form without an internal scroll area.
Mobile entry and sign-in use 24px horizontal panel padding, 48px controls, 16px input text and 20px to 24px fieldset gaps; restrict tighter spacing to review on short phones.
Inset the mobile form a further 8px from the page padding, giving it at least 24px outer gutters on each side.
Keep the form surface solid near its heading and gently fade its background to 84% opacity at the bottom; preserve full-opacity text, controls and the auth grain overlay.
Start the mobile content closer to the header so the extra space belongs to the form.
During invitation review, visually hide the introductory heading on mobile and center the form in the available height below the header, retaining its accessible page heading.
Keep touch feedback on the review checkbox itself, with a transparent label tap highlight and the shared keyboard focus ring.
Keep Back to home beside the shared theme toggle in the header before and after sign-in; mobile targets are at least 44px, and the narrowest header shortens the visible home label without changing its accessible name.
The product lockup also links to the landing page at `/`; it follows the same fragment cleanup and pending-request navigation lock as Back to home.
Use the auth form's exact local grain texture, with the existing neutral actions and brand lockup.
A faded ASCII factory skyline occupies the entire viewport width along the bottom, with sawtooth workshop roofs, a taller review tower, a replay hall and stacks of different heights behind the existing report, handoff, review and evidence story.
This user-requested scenery is specific to join and does not change the neutral workspace styling.
Scatter much fainter static ASCII reports, branches, invitations, browser frames, paths and gears across the whole page, with balanced right-side details and an annex completing the skyline's right edge.
Scale that complete scene together, reserve its top fade for sky, and pan the camera on mobile.
The decorative story pauses during form focus, when hidden or offscreen; reduced motion presents static evidence, and the page has no playback controls.
Fit normal supported viewports without page scrolling while allowing the document to grow for exceptional content or magnification.

### Account entry and personal settings

The selected split layout gives product context 46% of the desktop width and centers account actions in a 400px column.
The user requested the existing neutral direction with a better provider presentation and left-side animation on 2026-12-31.
Use a rounded neutral story panel, a 42px desktop headline and locally authored graphical illustrations in a column up to 560px wide.
Keep the Sign in and Create your account form titles at the same 32px size, weight 600 and line height 1.2 on desktop and mobile.
Sign-up explains the product value with an illustrated bug report, explicit steps and expected results, a second teammate's approval, and recorded outcomes to review before deciding what to fix.
Sign-in focuses on returning members: continue a report, review a teammate's plan, or inspect recorded outcomes in their workspace.
Give the figures accessible illustration labels and omit visible captions, as requested by the user; never fabricate recent activity or private records.
The sign-up graphic connects a written report to a human reviewer and then to a browser comparison; the sign-in graphic gathers report and evidence sheets into a workspace and returns focus to a report.
Apply a static, locally served monochrome grain texture to the left panel with an isolated overlay blend; preserve the neutral palette and keep text, graphics and form surfaces above the texture.
Google and GitHub each get a full-width 48px native POST button with a recognizable provider mark, followed by a quieter email divider and labeled email/password fields.
For desktop windows up to 850px tall, tighten the form's vertical gaps and use 44px provider buttons while retaining 48px inputs and primary actions, so an authentication error does not push the complete sign-in form below a normal 721px viewport.
Use the existing Vengeance-derived slide underline for the back link, the shared theme toggle, 16px inputs and black or white primary actions.
At 760px and below, or viewport heights of 480px and below, omit the entire story column and use the full-height form region.
In this compact layout, replace the Back to home link with a 17px product name and 28px monochrome mark in the form header, without an underline or a separate top section; invitation returns keep their existing destination on that brand link.
Extend the grain texture behind the compact form on the subtle neutral surface, while inputs and provider buttons retain their own surface colors.
The user's follow-up removes playback controls and requires distinct illustrations for each page.
Use a single CSS entrance sequence per illustration, finishing within 4.6 seconds, with static readable content for reduced motion.
Bound moving sheets to the illustration viewport, draw the sign-up handoff before the approval seal and browser outcome, and keep sign-in focused on returning to work rather than another onboarding sequence.
Keep the split shell at viewport height and the left story panel fixed within it; only the form region scrolls, including on narrow screens below the compact brand header.
Use a bounded grid row and a shrinking illustration region so the full artwork stays inside the panel as the viewport gets shorter.
Reclaim padding and text gaps before reducing the artwork so the graphic remains prominent on short desktop screens.
Place a quiet Created by Rohan Sharma credit at the bottom of the left panel, linking the name to `https://rohansrma.me`.
Password fields include a keyboard-accessible eye control with Show password and Hide password labels, an independent confirmation toggle, and a 44px target; toggling visibility preserves the input value and never submits the form.
Provider buttons share a submission lock and recover on browser Back.

The account name has a 45-degree upward-right arrow on its right.
Hover and keyboard focus show a Settings tooltip above the underlined name while keeping the name, arrow and team role visible.
Personal settings reuse the dashboard rail, page heading, content panels and account actions.
Profile, Security and Sessions are full-width vertical sections on desktop and mobile.
Adapt the actual WorkOS widgets to the available panel width: stack profile labels and security actions, wrap session metadata, and keep account values and buttons readable without clipping at 320px.
When session validation fails, remove private panels and open dialogs before showing a clear Sign in again or Reload page action; distinguish an ended session from an unavailable connection.
Keep the existing neutral surfaces, type and grain texture when hardening account and invitation states.

### Shared dropdowns and account identity

Use `src/components/ui/dropdown.tsx` for every application value selector, backed by Radix Select for keyboard navigation, typeahead, disabled choices, and focus return.
The team trigger fills the rail's available width (about 199px on desktop) with a 40px height; its popup matches the trigger width, with 36px desktop options and 44px mobile touch targets.
Long option names use visual ellipsis and a full-name title without widening the popup; roles remain readable to their right.
Use visible labels or an accessible label for compact selectors; distinguish selection from mere focus and never select a team merely by opening the menu.
Portals inside a modal navigation drawer stay inside that drawer, so the native modal does not make their options inert.
Escape dismisses the dropdown before the drawer; do not add a second custom selection widget.
Show the full first and last name in account context, using visual ellipsis only when the available width is insufficient.
Keep the unmodified full name in accessible text and the hover title; never replace it with a first-name-only value or persist it in browser preferences.
Use a two-column account row: the full accessible name occupies the flexible left column with visual ellipsis when necessary, and the selected team's role occupies a right-aligned second column at the sidebar's content edge.
Omit the account role when no team is selected or membership/session access is lost; never infer one global role across teams.
Place the theme toggle immediately to the right of Sign out on the same account-action row in both the desktop sidebar and mobile drawer, preserving its visible label and keyboard access.

The app mark is a single-color R/replay monogram, sourced once from `public/reprorelay-mark.svg` for the shell and favicon.
It must not introduce yellow, saffron, gradients, or a separate colored badge system.

Identifiers use the technical role and precisely labeled copy controls, such as “Copy team ID.”
Copy confirmation does not move focus; clipboard failure leaves the value selectable and explains manual copying.
Do not truncate the only representation of an ID.

Reports and queues use structured rows with title, target, lifecycle, assertion summary, and time context, with row actions scoped clearly.
Plan/evidence views retain execution order and show expected behavior next to outcome.
Distinguish “Assertion mismatch,” “Execution failed,” “Cleanup failed,” and “Verified.”
Evidence screenshots need protected delivery and review before sharing; public evidence links are not an existing capability.
Audit timelines show recorded event, authorized actor context, affected record, and time, not invented activity or local notifications disguised as audit records.
Use numbered participant labels for historical run, approval, proposal and verification attribution when member names are unavailable, with the same label for repeated actors within that record and “Not recorded” for missing attribution.
Explain that participant numbers apply only to the displayed record and do not indicate current team access; keep provider account IDs inside the owner’s advanced manual access form.
Proposals stay visibly separate from applied code changes.

Loading preserves reading order without inventing data, using one restrained indicator per region.
Empty states explain what is missing and offer only implemented, authorized actions.
Errors name the affected operation and a safe next step, never raw provider errors or sensitive payloads.
Do not add a generic retry that can replay browser work or an ambiguous run claim.

### Self-departure confirmation

Use consistent native checkbox semantics with a monochrome checked surface, contrasting tick, keyboard focus and system high-contrast fallback. Team sections use a page title and one-line summary on the left, with the selected team name and copyable ID on the right. Copy success changes the icon to a checkmark for at most two seconds and announces the result to assistive technology. Starting another copy clears the previous confirmation immediately. Access settings separates Invites and Members using underlined controls with counts. Names lead member rows, followed by role, owner-visible email and recorded inviter. Use numbered labels for duplicate or unavailable names and keep provider IDs inside the owner’s advanced manual access form.

Use a 21px workspace wordmark in the rail and drawer and 20px in the mobile header. Leave 12px between the human review note and the footer divider. Set the footer actions to 14px, use the danger color for Sign out and label the theme destination Light or Dark. Use a 4px sidebar scrollbar where supported and the browser's thin setting elsewhere.

Explain profile visibility before workspace entry. Show the notice on the team list and in the switcher when the list is out of view. Direct members open the workspace normally, and unconfirmed deep links show the same notice with an Open workspace action. Member rows refresh automatically and show a short explanation when WorkOS details are unavailable.

Place Leave this team in Overview under Team actions, the last section after the permissions table.
Only owners manage other people's access; any current member may review removal of their own membership unless they are the last owner.
Show the exact team name, complete ID, loss of access, preserved team data and external-browser limits before an initially unchecked self-removal attestation.
Initial focus stays on Keep unchanged; keyboard wrapping includes the checkbox even while confirmation is disabled, Escape cancels only before submission, and cancellation restores trigger focus.
Pending or uncertain writes must prevent duplicate submission/navigation, changed context discards review, and a confirmed response hides the old settings while reactive membership removal clears the shell.
Local synthetic validation on 2026-12-30 includes inline review of eight both-theme confirmation captures at 1440/1024/390/320px with no overflow or page errors, plus the existing contrast regressions; live installation/departure remains separately gated in `TODO.md`.

### Strict empty-team deletion

Place Delete an empty team after Leave this team in Overview for owners only, using the existing neutral panel, danger controls and shared dialog.
Display category-only blockers and explain unavailable/loading eligibility without hiding independent existing settings; never offer a cascade fallback or suggest deleting content to make the team empty.
The dialog shows the exact name/full ID, retained team identity and audit-only membership, permanent closure of normal use, no physical erasure, no restore action and no external-browser termination guarantee.
Group the name and muted complete ID above a separator, keep confirmation text in a single wrapping column, and align attestation text beside the 20px checkbox with a 12px gap and a minimum 44px label target.
Make the team name a keyboard-accessible copy control with the shared copy/check icon feedback, an announced result and selectable text with manual guidance when clipboard access fails; copying does not fill or confirm the deletion form.
Separate the right-aligned action row with 24px of top margin, a subtle divider and 16px of padding; retain stacked mobile buttons, bounded dialog scrolling and readable disabled danger-button text in both themes.
Require exact typed-name entry and an initially unchecked attestation; typing resets attestation, Keep unchanged receives initial focus, and keyboard wrapping includes both the text field and checkbox.
Pending/uncertain states prevent replay and navigation, changed context discards review and acknowledged deletion hides old settings before reactive active-team removal.
Inline review of eight light/dark 1440/1024/390/320px synthetic confirmation captures passed on 2026-12-30 without overflow, page errors or a blocking visual finding; existing contrast checks passed, with no palette, font or layout redesign and no live-deletion claim.

## Worker approval, future surface

Use a focused task surface with pairing context, team selection, permission/consequence review, and explicit approval, in that order.
Show the non-secret comparison phrase, real team/role, granted access, expiration, and a warning that the opted-in CLI can attempt an already approved run.
Pairing is not independent run approval and must not be described as harmless or read-only.
Support pending, expired, disabled, no-team, viewer-only, backend-unavailable, approved, and revoked states.
Expired requests cannot offer approval; never silently refresh or recreate a pairing.
Never render tokens, proofs, capabilities, cookies, or provider connection URLs.
This surface is not part of the initial team-shell slice.

## Component sources

Use suitable primitives from the user-requested libraries, preserving this system over library defaults.
Watermelon Card 8 supplies the plain heading/body composition; Vengeance Line Hover Link supplies only its slide-underline variant, shortened to 120ms with reduced-motion support.
Adapt source locally rather than installing unreviewed CLI output or adding unrelated animation dependencies.
Keep source attribution and MIT license notices in `docs/licenses/`.
Canvas UI's requested `/docs/components` URL returned 404; its current `/components` catalog contains graphical page effects that conflict with this brief, so none are introduced in this slice.

## Do's and Don'ts

No neon-on-black console, factory ornament, fake machine controls, marketing hero, giant metric cards, wall of tiles, arbitrary gradients, glow, or decorative charts.
Do not use tiny uppercase monospace labels as the product's personality.
Do not claim connection, reproduction, success, or verification without evidence, expose credentials, or let polish imply that unfinished functionality exists.
Test keyboard navigation, focus, narrow screens, long names, empty teams, denied permissions, expired requests, and reduced motion at the relevant implemented scope.

The existing execution handoff also explains unavailable pricing or balance and exhaustion of the shared lifetime $5 USD team allowance, withholding execution controls in each case.
This copy-only refinement keeps the approved Evidence Workspace layout, typography, colors and controls, with both budget blockers checked at 320px in light and dark themes.

The worker screenshot authorization page at `/app/artifact` inherits the same Evidence Workspace panels, neutral theme tokens, Hanken Grotesk/Commit Mono and existing consequence-confirmation dialog.
It presents the public comparison phrase and exact team/run/step/fingerprint, an unchecked quarantine acknowledgment and a separate confirmation; reconciliation explicitly authorizes metadata only, and uncertain writes remove further actions until status is reloaded.

The automatic-dispatch extension retains the incumbent Factory panels, structured rows, typography and neutral palette.
Its execution panel distinguishes recorded worker state, heartbeat age, access deadline and last reported stage, with direct inspection actions rather than simulated progress or an execution button in the overview.
Worker pairing discloses the exact session allowance before the existing unchecked attestation and explicit access approval.
The private replay-video extension keeps the same Operate surface, neutral tokens and structured rows, with initially unchecked recording consent in plan entry and a separate recording approval in the existing queue.
Run details uses native video controls only for actual validated WebM, an explicit open/review action, three whole-clip sharing attestations and the existing consequence dialog for sharing or deletion.
The player receives keyboard focus on opening, has a visible focus ring and is removed on connection/access/record changes or expiry; reporter-step attachments retain ordered review without a player.
Inline review of synthetic desktop and narrow-screen light/dark captures found the dispatch rows legible and within the document width; the local browser checks cover keyboard exact-run navigation and both-theme layouts without a new visual direction or independent-review claim.
