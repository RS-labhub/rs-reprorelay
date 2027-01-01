---
version: 1
slug: "src-components-workspace-workspace-topbar-tsx"
primary_target: "src/components/workspace/workspace-topbar.tsx"
related_targets:
  - "src/components/workspace/notifications.tsx"
  - "src/components/workspace/workspace-search.tsx"
---

# Workspace topbar

Mode: Operate, developer-first web workspace, extending the established Evidence Workspace.
Scope: shared topbar, selected-team recent-record search and notification popover; no backend changes or live writes.
The user approved the compact page-name/search/bell composition and workspace-page plus recent-report/run search on 2027-01-01, and explicitly requested tests.
Acceptance: exact-record navigation, bounded authorized reads, honest search-window wording, no implicit notification writes, native dismissal, keyboard access, narrow-screen fit in both themes, disposal after context/access loss, and existing write locks.
The user's follow-up replaces mobile search with a single header row containing the brand, bell and navigation menu, and asks for a smaller desktop search with a Cmd/Ctrl+X hint and shortcut that preserves Cut in editable fields.
The next correction narrows notifications to a 320px mobile cap with 24px side clearance, preserving the 440px desktop cap; confirmed missing backend functions receive setup guidance rather than an access/connection assumption, while stale content stays hidden.

## Direction contract

**THESIS:** Shared workspace utilities occupy one quiet row so the overview leads with team work.

**OWN-WORLD:** Inherit the neutral palette, Hanken Grotesk, existing stroke icons, 232px rail, control radius and light/dark surfaces from DESIGN.md.

**STORY:** Find a workspace page or a recent authorized report/run, or inspect personal notifications and explicitly change read state.

**FIRST VIEWPORT:** Desktop places page context at left and a search field capped at 288px with a platform shortcut hint beside the 44px bell; mobile uses one sticky row with the brand, bell and 44px navigation menu in that DOM order, with no search or extra utility row.

**FORM:** seed: none (pinned), user refinement: "there should be no search bar in mobile view" and "the notification should be left to the navigation"; keep the established visual world and compact desktop search with the requested Cmd/Ctrl+X hint.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
