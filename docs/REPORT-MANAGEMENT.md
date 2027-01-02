# Report editing and deletion

The report detail page now exposes Edit report beside the title and Delete report after run requests for current developers, admins and owners.
Viewers keep read-only access.
Editing updates both title and description inline, with explicit Save changes and Cancel editing controls.
Text uses the existing 160-character title and 4,000-character description limits, trims surrounding whitespace and renders as literal text.
The target, reporter, creation time, saved run plans and approvals are not edited by this operation.
Disabled targets do not prevent correcting report text.

## User-selected deletion policy

On 2027-01-02 the user chose Allow deletion only when no runs or sessions are linked.
Deletion permanently removes only the report row, retains its audit history and returns to the Reports list after an exact successful acknowledgement.
Any linked run blocks deletion regardless of lifecycle status, including cancelled, failed and completed runs.
Any reporter-step session or replay-video lifecycle record also blocks deletion, including expired or deleted-session tombstones.
There is no cascading deletion, unlink operation, history purge or archive behavior in this slice.
The confirmation names the report and states the irreversible effect, starts with Keep unchanged focused, and supports Escape before submission.
Pending confirmation cannot be dismissed, duplicated or repeated in another application flow.

## Backend contracts

`reports.update` and `reports.remove` require an authenticated identity, current database membership and `report:write` permission, then check the supplied report belongs to that team and its target is in the same team.
Both require the exact displayed title, description and nonnegative safe-integer revision; old records start at revision zero through an optional schema field.
Updating meaningful text increments revision, preventing concurrent overwrite and edit-away/edit-back stale snapshots; a same-text update is a no-op without another audit.
`report.updated` or `report.deleted` is recorded in the same transaction as its write, and an audit failure rolls the whole change back.
Deletion additionally requires explicit review and uses bounded indexed existence checks for runs, captures and replay videos in the same transaction, serializing against concurrent run or capture creation.
`reports.get` now adds deletion availability derived from these existence checks; the remove mutation never trusts the advisory value supplied by a client.

## UI failure and lifecycle behavior

All management writes share the existing report/navigation lock and use no automatic application-level retries.
Missing mutation functions and ambiguous responses produce sanitized recovery and lock further changes until reload; stale snapshots also require reload and review.
Access denial hides report records, and role/team/session changes dispose edit and confirmation state with the existing workspace lifecycle.
Reactive report changes discard an old edit or confirmation; newly observed linked history prevents confirmation.
The connected detail query uses an explicit error state so a report disappearing through subscriptions does not throw during deletion.
An early reactive missing-report response does not count as deletion acknowledgement; the UI waits for the mutation's exact report ID before returning to the list.

## Source and installation scope

Backend changes are `convex/reports.ts` and the optional `reports.revision` field in `convex/schema.ts`, without a migration, new index or new scheduler.
The UI is in `src/components/workspace/{report-content,report-deletion,report-detail,connected-reports,reports-section,settings-feedback}.tsx` and `src/app/workspace.css`.
The operator-approved full development sync completed on 2027-01-02 at 09:08 UTC, installing both mutation exports, the changed get response and the optional schema field together with the reviewed capture/worker/video/artifact/retention contracts and screenshot-cleanup schedules.
Read-only metadata at 10:16 UTC confirmed the development backend matches the frontend, exposes all 100 source-defined functions and three HTTP routes, and marks `reports:update` and `reports:remove` public.
Environment files remained unchanged; the initial invalid helper-path rejection was corrected by renaming `convex/lib/{evidenceStorage,runRecovery}.ts` and their imports before the successful sync.
`CLOUD-DEVELOPMENT.md` records installation evidence and supersedes the earlier pending-installation notes for this candidate.
No real report edit or deletion, worker start, paid browser, frontend deployment, commit or push was performed; authenticated CRUD and actual scheduled cleanup effects remain unverified.

## Validation

`bun run check` passed lint, both TypeScript projects and all 1,400 unit/Convex tests across 87 files, including 18 report-management contracts.
`bun run build` passed production compilation, TypeScript and all 22 application routes.
All 39 synthetic report/connector Chrome checks passed, including inline validation/cancel/save, inert text, writer/viewer controls, pending locks, stale/denied/uncertain writes, linked-history blocking, reactive updates, confirmation, deletion navigation and subscription-before-acknowledgement timing.
All 64 selected recorder/history/connector Chrome checks also passed afterward, preserving recorder consent, private review, session lifecycle and responsive behavior.
Both-theme 1440/1024/390/320px edit and confirmation checks passed overflow and keyboard focus, with desktop/mobile renders reviewed locally under ignored `artifacts/report-management/`.
Impeccable's changed-file detector reported existing shared-stylesheet advisories, with no findings in the new report management components or their added styles.
Post-sync `bun run check` again passed lint, both TypeScript projects and all 1,400 tests across 87 files, followed by a successful production build of all 22 application routes against the analyzed generated bindings.
The local UI review disposition is ship; synthetic/mock behavior and installed functions do not establish authenticated edit or deletion acceptance.
