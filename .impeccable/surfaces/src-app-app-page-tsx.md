---
version: 1
slug: "src-app-app-page-tsx"
primary_target: "src/app/app/page.tsx"
related_targets: []
---

# Team workspace

Mode: Operate, web, developer-first.
Product framing confirmed on 2026-12-31: help software teams turn a bug report into a repeatable browser test, with developer-written steps and expectations, independent teammate approval, and recorded outcomes the team reviews before deciding what to fix.
Use general UI bugs in examples; checkout pricing is not the product focus.
Scope: authenticated `/app` shell and selected-team Access settings, Approved targets, Reports, and Approval queue extensions, preserving the current shell, fonts, theme behavior, and structured rows.
Acceptance: only identity-scoped `teams.mine` records appear; `teams.create` is an explicit authenticated action; switching clears the prior team context; removal never leaves stale details; pending creation cannot submit twice; failed creation is not automatically retried; session loss hides team content; errors are sanitized; no worker action or vendor execution occurs.
Additional acceptance: owner-only known-WorkOS-ID access changes, explicit confirmation of removals and role changes, last-owner protection, member-readable settings, admin/owner target registration with unchecked authorization attestation, enable/disable review, sanitized errors, duplicate-action locks, no mutation replay after uncertain failures, and no retained records/forms after team, role, or session changes.
Report acceptance: member-readable recent reports and stored immutable plans; developer-or-higher explicit report creation against an enabled approved target; plain report text only; 1 to 12 typed click/assert-text actions, at least one assertion, stable test-ID selectors, bounded path/text; edit/reorder/remove controls invalidate the preview; only an explicitly reviewed snapshot can request an awaiting-approval run; target/role/session loss hides obsolete forms; pending/uncertain writes cannot replay; no approval, worker claim, target fetch, model call, or execution.
Approval acceptance: member-readable bounded oldest-first awaiting/queued records with explicit truncation, server-derived eligibility and tenant-safe joins; a different admin/owner reviews the immutable snapshot and explicitly attests before confirming approval; only admins/owners can confirm cancellation of pending/queued records; target/status/context/role changes invalidate review; race denials and uncertain responses never replay a mutation; no claim, worker pairing, browser execution, or backend deployment.
Worker pairing extension confirmed by the user: local implementation first, extend the existing workspace, no backend sync or real account mutations.
Worker acceptance: CLI request deep link reads context only; never preselect a team; unchecked comparison confirmation; current developer-or-higher membership and explicit access consequences; exact scope and bounded expiry; session-scoped revocation; no claims/execution; disabled, expired/closed, unavailable, no-team, viewer-only, pending and uncertain states; no credential display or storage; late responses cannot restore obsolete context.
Runs extension confirmed by the user: a selected-team Runs navigation section with a bounded status-filtered list and read-only details, plus a per-run recorded lifecycle timeline rather than a team-wide audit surface.
Run acceptance: independently show lifecycle and validated assertion outcomes; preserve action indexes, immutable expectation text and failure codes; distinguish recorded expiry from a locally elapsed deadline; indexed team/entity events with honest window/omission labels; hide cached data after query/authorization/session failure; no mutations, execution, artifact links or fabricated events.
Outcome-first refinement on 2027-01-01: show each unmet expectation's approved step and literal expected text in a named Run outcome region, with safe next guidance and separate private evidence before technical IDs and lifecycle history; unavailable observed text, click outcomes, failure steps and result images read Not recorded, and additional capture requires a separate data-contract review.
Notification extension on 2027-01-01: inherit the existing workspace and add an inline personal Notifications disclosure across selected-team sections, with exact-run links and explicit read/unread actions.
The operator selected current report authors, requesters and approvers as recipients, deduplicated per membership and run; Convex persists each private state, without historical backfill, email or third-party delivery.
Notification acceptance: bounded newest-50 reads and honest unread-window/omission wording; only validated recorded issues; current identity, membership and related-record authorization; no implicit marking on open; changed team, role, account, access or query context disposes obsolete items; pending/uncertain writes lock workspace navigation without application replay.
Needs attention extension requested on 2026-12-31: inherit the existing workspace composition and structured rows, with a shared filter in Runs and an issues section before Overview activity; show report, app, requested/finished time, issue type and direct exact-run inspection.
Attention acceptance: membership-authorized reads of the newest 50 completed and 50 failed requests, at most 50 matching rows and five in Overview, explicit partial-history and empty-window wording, validated completed mismatches only, distinct execution/cleanup/recorded-expiry issues, and no inferred expiry, total-team zero, new execution or backend sync.
Evidence extension confirmed on 2026-12-30: the user chose "Run details (Recommended)" and "Solid masks (Recommended)"; inherit the existing world and add an Evidence section inside completed/failed run details, with keyboard-editable opaque rectangular masks, an in-memory flattened preview and explicit independent team-sharing confirmation.
Evidence acceptance: no automatic image fetch or upload; server-derived per-record action hints remain supplementary to Convex authorization; current membership/run context on every request; prepared-copy review invalidates on edits/context changes; no public file URLs or browser storage of bytes; revoke decoded buffers and clear canvases on close, expiry or context loss; pending/uncertain operations lock navigation without replay; synthetic tests only, no sync, account changes, workers or Anchor.
Proposal extension confirmed on 2026-12-30: the user selected "Run details (Recommended)" and "Review only (Recommended)"; add stored proposal browsing and independent accept/reject review beneath evidence in completed run details, without creation, models, a new navigation destination or any applied-code state.
Proposal acceptance: bounded run-scoped reads; database-derived eligibility; exact stored proposal/evidence snapshot binding on review; plain text diff with visible change markers and escaped control characters; explicit unchecked inert-review attestation and consequence confirmation; hide obsolete detail/dialogs on record/query/access/context change; pending/uncertain decisions lock all run/workspace mutations and navigation without replay; accepted means reviewed, never applied or verified.
Verification extension confirmed on 2026-12-30: the user selected Extend Run details and Same target first, with the existing queue for new independent approval and the incumbent visual world unchanged.
Verification acceptance: same registered target plus explicit fixed path; original completed mismatch and exact source snapshot; immutable copied actions/assertions; preview and unchecked attestation before a confirmed awaiting-approval request; bounded related-run metadata and action-aligned original-versus-verification comparison; derived verified assertions only from valid independently approved completion, never code/deployment verification; shared pending/uncertain locks and stale/query/access loss disposal, with synthetic/mock tests and no backend sync or execution.
Not included in this slice: team-wide audit, proposal creation/generation, different-origin verification, backend deployment, scheduled retention, or live multi-user/storage verification.
User confirmed on 2026-12-29: extend the current workspace rather than introduce separate pages; known WorkOS IDs with confirmation, not invitations.
Team invitations selected on 2026-12-30 supersede the earlier no-invitations scope for this extension: owner-only creation/revocation inside Access settings, a Join a team link from the workspace list and a minimal focused `/join` handoff using the same panels, fonts and tokens, not a new visual world.
Invitation acceptance: expiring single-use owner grants with viewer default and explicit role/risk review; secret link material stays in a fragment and memory, is removed from the address bar before sign-in navigation, is not persisted or logged, and is cleared on access/context loss; signed-in recipients explicitly inspect team/role then attest and confirm, with no automatic membership write or mutation replay.

## Direction contract

Billing extension requested on 2027-01-02: show a compact Current expenses section on the selected-team overview and put the full paginated run-cost history in Billing under team settings.
Mode: Operate, inheriting the approved Evidence Workspace direction without a new visual identity.
Billing thesis: make existing reserved run costs and remaining allowance readable in seconds, with no invented invoice totals.
Billing composition: retain the next-action panel, add a plain definition list of reserved costs, remaining allowance and lifetime allowance, followed by View billing in Settings; Settings uses structured run rows and explicit older/previous page controls.
Billing interaction: read-only member access, exact-run inspection, bounded pages, navigation locks, reactive balance/error/loading states and disposal on team, role, account, session or connection change.
Billing finish: verify both themes and desktop/mobile widths against existing tokens, plus mocked transport and Convex authorization contracts; no new payments, backend installation or paid execution is authorized by this extension.

Factory extension requested on 2027-01-01: add a selected-team Factory sidebar/search destination within the existing workspace, using the incumbent panels and ordered structured rows to connect targets, reports, independent approvals, worker handoff, outcomes, inert proposals and verification.
Factory acceptance: read only current authorized team records, label bounded windows and unknown worker availability, offer role-appropriate navigation and exact request links, preserve URL/reload and pending-action locks, and hide obsolete data after team, role, session or query changes.
The addition inherits the approved Evidence Workspace world and does not introduce a new visual direction, backend authority or execution permission.

Automatic execution extension requested on 2027-01-01: retain the current Factory composition and pairing form, adding a read-only execution panel for bounded worker registrations, heartbeat age, access expiry, consumed allowance, last reported execution stage and direct active/terminal run inspection.
Dispatch acceptance: explicitly show the one-to-five session allowance before pairing approval; page loading never starts or pairs a worker, queued work never proves presence, stale heartbeat never releases a run, and pending/uncertain workspace navigation locks remain effective.
The local CLI is a separately authorized executor with database membership checks and bounded claims; backend installation, live account/run mutations and paid execution remain separate gates.

**THESIS:** “The Evidence Workspace” prioritizes developers reading real records over decorative dashboard furniture.

**OWN-WORLD:** Inherit the user's latest workspace composition, Hanken Grotesk/Commit Mono, shared dropdown, neutral gray/charcoal navigation, black/white primary actions, and near-black neutral dark surfaces in the updated `DESIGN.md`.

**STORY:** An owner opens existing Access settings, chooses a role and explicitly creates a one-use invitation; a signed-in recipient reviews the exact team and role and confirms joining, without gaining access merely by signing in or knowing a team ID.

**FIRST VIEWPORT:** Preserve the 232px rail and existing Access settings; invitation controls form a named section below the roster using the shared dropdown and black/white actions; the focused Join task shows the product mark, task heading, secret-entry/review state and one explicit primary action within a bounded panel, stacking actions at narrow widths.

**FORM:** seed: none (pinned), user selected "Owner invitations (Recommended)"; inherit the existing Evidence Workspace and extend its operational forms without a new visual identity or decorative layout.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
