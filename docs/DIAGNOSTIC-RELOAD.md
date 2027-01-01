# Bounded diagnostic reload

The direct public diagnostic in `tests/live/docmanager-paid.mts` recognizes the separate `--allow-homepage-reload-once` approval flag, with reload disabled by default.
It permits one homepage reload in the same paid session after HTTP 200 and a real timeout waiting for the main landmark, before any click or later navigation.
JavaScript errors alone, HTTP errors, connection failures, cancellation and an unexpected destination do not qualify.
The policy does not amend immutable stored plans or enable worker retries.

Before reload, the harness emits and retains the named initial failure and writes an exclusive sanitized `homepage-initial-failure.json` under ignored paid-attempt evidence.
Failure to preserve that record prevents reload.
The original recording remains in the same session, and recovery cannot erase the initial failure, change the overall diagnostic to passed or resume Sign In and documentation actions.
The final `homepageReload` receipt retains the approval, attempt count, initial failure, reload outcome, HTTP status and blocked-request count without raw error or page payloads.

Reload has a fixed 15-second allowance for route setup, navigation, requests and the second visibility check, entirely within the original 65-second observation window.
Browser setup, initial navigation, content waiting and evidence persistence consume that original window; fewer than 15 seconds remaining prevents reload.
Cancellation reaches the navigation, visibility wait and HTTP transport.
The exact original homepage URL must match before and after reload, and one-shot inspection plus a retained document guard prevent a second reload or page-script navigation.
Only same-origin GET/HEAD transport is allowed, the main document must use GET, subframes are denied, and documents and subresources cannot follow redirects or retry transport.
HTTP 200 alone does not establish recovered rendering.
After the reload allowance expires, its retained request guard denies resource traffic while title heartbeats may continue the observation window.
Application origin guards and local DNS checking remain application controls rather than an infrastructure network sandbox.

The consumed paid-attempt markers are unchanged.
Another live diagnostic requires fresh approval for the paid session and explicit approval of the reload flag.
Previewing the policy makes no provider or target request:

```powershell
bun tests/live/docmanager-paid.mts --record --allow-homepage-reload-once
bun tests/live/docmanager-paid.mts --record
```

The explicit local-fixture mode accepts only HTTP loopback origins with unprivileged ports for synthetic Chrome tests.
The paid harness always uses its fixed public HTTPS origin and cloud-mode validation.
Local timing and negative contracts are in `tests/unit/diagnostic-reload.test.ts`, with real browser regressions in `tests/browser/diagnostic-reload.spec.ts`.
Before commit preparation, full-workspace check passed 1,052 tests across 67 files, build passed and all 16 selected synthetic Chrome checks passed.
The isolated commit candidate additionally passed lint, both TypeScript projects, 956 unit/Convex tests across 62 files, build, the explicit `.mts` harness typecheck, both zero-provider-call previews and all 16 selected Chrome checks.
These results establish local behavior only; no live reload or additional paid session was executed.
