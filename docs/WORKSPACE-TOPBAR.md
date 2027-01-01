# Workspace topbar

The approved local refinement moves notifications out of Overview content and into a shared compact topbar beside workspace search.
The existing neutral visual system, sidebar navigation, page headings and role-appropriate overview actions remain the reference.
Below 768px, one sticky header row contains the brand, notification bell and navigation menu in that order, with no search field or second utility row.
From 768px, search is capped at 288px wide with a 36px field and a platform-specific Cmd/Ctrl+X key hint.

## Search

Search first offers workspace-page navigation without reading team records.
Cmd/Ctrl+X opens and focuses desktop search only outside editable controls and while workspace navigation is available; normal Cut remains available in inputs, textareas, contenteditable regions and search itself.
The shortcut is inactive on mobile and while a modal dialog is open, and does not repeat, intercept composed input or accept extra Alt/Shift modifiers.
With a selected team and at least two typed characters, the open popover subscribes to the existing authorized `reports.list` query and six `runs.history` lifecycle windows.
The query text stays in memory and filters those snapshots locally, without new backend calls for every character, browser storage or a new backend search endpoint.
Search covers report titles and IDs, plus run report titles, target names, IDs and lifecycle labels, within the newest 100 reports and 50 runs per state.
It displays at most five report matches and five run matches, states those bounds and warns that older records may be absent.
Each snapshot must match the selected team and requested lifecycle filter; loading, denied, inconsistent and failed reads withhold previous records.
Results open the exact existing report or run through the workspace's navigation guards, with independent authorization in the existing detail queries.

## Notifications

The 44px bell displays a monochrome unread badge for the accessible newest-50 window, with an accessible description stating that bound.
The popover retains private explicit read/unread actions, omission notices, distinct issue labels and exact-run links.
Its mobile width is capped at 320px with 24px side clearance, compared with 440px on desktop; the positioning hook reads the responsive CSS width and gutter rather than assuming the desktop size.
Missing installed notification functions show setup guidance, while structured access failures and unknown errors receive distinct sanitized recovery text; none of these failures appear as an empty or zero-unread inbox.
Opening it does not change read state or shift the overview; inspecting a run closes the popover without marking it read.
Long titles have a bounded visual preview, preserving the full literal text for assistive technology, native title disclosure and exact-record inspection.
The bell remains available to reopen recovery feedback during a pending or uncertain save, while state-changing actions and workspace navigation remain locked.

## Interaction and access

Native top-layer popovers handle Escape and outside-click dismissal, and opening one utility dismisses the other.
Search adds arrow-key navigation between result actions and restores focus on explicit dismissal; notification Escape dismissal restores bell focus.
Both popovers are bounded to the viewport and scroll internally, including short mobile windows; mobile retains the existing Navigation drawer.
Crossing into mobile closes search, clears its query and disposes record subscriptions; the notification controller stays mounted so pending/uncertain read-state changes retain their locks and feedback while its bell moves with the responsive header.
Selected-team tools are portaled from within the existing profile-visit and record-navigation boundaries, retaining their gate, context and lock lifecycle.
Closing search unmounts the record subscriptions and clears its query; team, role, account, access, membership, session and connection changes dispose obsolete tools.

## Validation

`tests/browser/workspace-topbar.spec.ts` uses the synthetic connected transport in `tests/fixtures/notifications.tsx`, with no live credentials, backend writes or browser execution against a target.
The suite covers exact report/run and page navigation, bounded/on-demand reads, keyboard and dismissal behavior, mutual exclusion, loading/empty/error states, foreign records and wrong lifecycle snapshots, cached-data removal, context changes, navigation locks, long literal text, viewport bounds and mobile navigation.
Responsive coverage includes both sides of the 767/768px breakpoint, absent mobile search, bell/menu order, platform key hints, shortcut focus, preserved Cut and pending/uncertain saves across viewport changes.
The existing notification, Overview, first-visit, Runs and navigation-icon regressions remain part of the selected browser acceptance.
Run the standard `bun run check`, `bun run build` and `bun run test:browser tests/browser/workspace-topbar.spec.ts tests/browser/notifications.spec.ts` commands from the project root; use the configured Chrome browser channel when the local browser installation requires it.
Execution counts, final outcomes and visual-review evidence are recorded in `TODO.md` and `hackathon.md`; local synthetic verification does not install the notification backend or complete real notification delivery acceptance.
