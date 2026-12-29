# Connections and local setup

## Current state

| Integration | State after initialization |
| --- | --- |
| Entire/OpenCode | Enabled locally; `entire agent add opencode` executed; uploads disabled; first commit needed for checkpoints |
| Impeccable | Project skill installed; confirmed PRODUCT.md; designed dashboard/visual direction not yet built |
| Convex | Local configuration detected; normal codegen verification returned 401 (CLI sign-in needed); no deployment created by this agent |
| WorkOS | Auth routes, provider and JWT configuration ready; account values and sign-in verification pending |
| Anchor Browser | Key presence detected privately; execution disabled; lifecycle mocked in tests; no paid sessions created |
| Mastra | Actual deterministic workflow runs locally; no model calls or external service needed |
| Daytona | Devcontainer file only; not a runtime integration or active sandbox |

`bun run connections` checks presence, never validates keys or calls vendors. It must not be interpreted as proof of connection.

## 1. Environment

Copy `.env.example` to `.env.local` only if you have neither `.env` nor `.env.local` already. Keep values out of Git and chat.
An existing private `.env` was detected during initialization and left untouched. Scripts accept both files;
`.env.local` takes precedence, so do not create a blank local file that masks existing working values.
Use Node 24 LTS or Node 22.22+. Do not disable TLS verification if a download fails.

There are **two environment stores**: `.env.local` for Next.js/the local worker, and the Convex deployment's own
environment for backend functions. Setting a value in one does not automatically set the other.

## 2. WorkOS AuthKit

1. Create/select a **development** environment at <https://dashboard.workos.com>.
2. Configure redirect URI `http://localhost:3000/callback`.
3. Configure initiate login URI `http://localhost:3000/sign-in` and sign-out URI `http://localhost:3000`.
4. Set `WORKOS_CLIENT_ID`, `WORKOS_API_KEY`, `WORKOS_COOKIE_PASSWORD` and `NEXT_PUBLIC_WORKOS_REDIRECT_URI`
   in `.env.local`. Generate a random cookie password of at least 32 characters in a trusted local password manager.
5. If your WorkOS environment requires CORS configuration, allow `http://localhost:3000`.
6. Once the backend is configured, visit `/sign-in`; confirm your user appears in WorkOS and `/api/workspace`
   returns only your memberships. A fresh user has no teams until they create one.

No API key/cookie password uses `NEXT_PUBLIC_`. The redirect URI and Convex client URL are public configuration.

## 3. Convex DB: choose the intended development deployment

`CONVEX_DEPLOYMENT` selects a deployment; it does not authenticate the CLI. The initial codegen attempt returned `401 MissingAccessToken`, so complete CLI sign-in interactively with the account that owns or can access your existing project:

```powershell
bunx convex login
```

### Existing cloud development deployment

A value such as `CONVEX_DEPLOYMENT=dev:your-deployment-name` selects a cloud development deployment. Keep the intended value in `.env.local` (or your existing `.env`) and ensure `NEXT_PUBLIC_CONVEX_URL` matches that deployment's URL from the Convex dashboard. Do not overwrite working values with a blank `.env.local`.

This project's `convex/auth.config.ts` also requires `WORKOS_CLIENT_ID` in the Convex deployment's own environment, not just in the local environment file. Before the first sync, set the **same public WorkOS client ID** on the intended development deployment:

```powershell
bunx convex env set WORKOS_CLIENT_ID 'your-public-workos-client-id'
```

Then start development sync in one terminal:

```powershell
bun run convex:dev
```

This command pushes backend functions and schema to the selected development deployment and watches for changes. Use it only when ready to sync that backend. If prompted to configure a project, choose the existing intended project, not a new one. Do not use `bunx convex deploy` for this setup because that command can target production.

### Local development deployment

Only choose this path if you want backend compute on your own machine instead of your existing cloud deployment:

```powershell
bun run convex:local
```

The shortcut runs `convex deployment select local` followed by `convex dev`. It changes the selected deployment and can update the deployment and URL values in `.env.local`; it may require CLI sign-in or a backend download. The installed CLI rejects `convex dev --dev-deployment local` without `--configure`, so do not use that old shortcut.

Set `WORKOS_CLIENT_ID` in the local backend's environment too, keeping the backend running in a separate terminal while setting it. To intentionally switch back to the current project's personal cloud development deployment, run `bunx convex deployment select dev`, then `bun run convex:dev`.

Do not put WorkOS or Anchor secrets into public configuration. Convex only needs the WorkOS client ID for JWT validation; the local Next.js server needs the API key and cookie password. Run `bun run dev` in another terminal for Next.js. Keep the Convex watcher running for sync; a local backend also stops when its watcher stops.

Generated bindings are checked in as ordinary source artifacts once the owner chooses to commit.
The offline bootstrap uses the **installed CLI templates**, via a narrow internal import/parser, and performs no deployment.
It is a bootstrap fallback, not a supported replacement for analyzed codegen. After onboarding use
`bun run convex:codegen` and regenerate after schema/API changes. The lockfile pins the template format.

### Team bootstrapping

After sign-in, GET `/api/workspace` lists only the current identity's teams. A same-origin authenticated
POST to that endpoint with `{ "name": "My team" }` creates a team and makes its creator the owner atomically.
Until the dashboard exists, this can be called from your own browser console on the local app:

```js
await fetch('/api/workspace', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'My team' }),
}).then(response => response.json())
```

Owner-only `teams.setMember` grants roles by a **known WorkOS subject** (`user_...`). This slice does not send email
invitations, verify invite acceptance, or sync organization membership from webhooks. Do not invite unknown subjects.
A second real admin/owner must approve runs requested by the first person; there is no self-approval shortcut.

## 4. Entire + OpenCode

Already run in this repository:

```text
entire enable --agent opencode --agent-help-skill --no-init-repo --skip-initial-commit --skip-push-sessions --telemetry=false
entire agent add opencode
```

`entire status` confirms Enabled / OpenCode / automatic checkpoint pushing disabled.
Installed CLI 0.13.4 writes `.opencode/plugin/entire.ts` (singular `plugin`); preserve its generated contents.
There is no remote repository and no commit. **Capture/checkpoints cannot be verified before the first commit.**
When the owner authorizes an initial commit, review `.entire/settings.json`, `.entire/.gitignore` and the plugin too.
Use `entire agent-help` for current usage. Reopen OpenCode in this project or use `/reload` to load project configuration.
Do not upload session logs until explicitly approved; redaction is best effort.

## 5. Anchor Browser

1. Redeem participant credits from the registration email and create a key at <https://app.anchorbrowser.io/api-keys>.
2. Store it as `ANCHORBROWSER_API_KEY` in `.env.local`; keep `REPRORELAY_ENABLE_ANCHOR=false` until a real run is approved.
3. Register only an owned/authorized public HTTPS target in Convex; the admin attests permission to test it.
4. Create a report and a typed plan, have a **different** admin approve it, then configure the local worker.
5. A cloud browser cannot reach `localhost`. Do not expose a dev server or open a tunnel without a separate decision.

The adapter uses the documented REST host `https://api.anchorbrowser.io`, the `anchor-api-key` header, CDP,
three-minute vendor timeout, disabled recordings, and DELETE session cleanup in `finally`.
It sets `domain_allowlist`; the Playwright request gate is stricter (exact origin, GET/HEAD only).
Feature availability may vary by your redeemed plan; unsupported settings fail closed rather than silently relaxing safety.
No key-validation run has been made because session creation can spend credits.

## 6. Run the local factory worker (later, after account setup)

Set `REPRORELAY_TEAM_ID`, `REPRORELAY_WORKER_TOKEN`, and `REPRORELAY_ENABLE_ANCHOR=true` privately.
The worker token must be a valid, short-lived **WorkOS access token** for a developer/admin/owner of this team,
obtained through the AuthKit session (`useAccessToken` in the forthcoming dashboard). There is no automatic token handoff
or refresh daemon in the foundation. Never use a Convex admin/deploy key, never paste a token into chat,
and never expose a public token-export endpoint just to make the CLI convenient.

Then, only with explicit approval to spend browser credits:

```text
bun run factory:once
```

One invocation claims at most one run. It does not poll, retry execution, edit code, commit or deploy.
The worker records assertion outcomes in Convex and saves screenshots under ignored `artifacts/<runId>/`.
Treat files as sensitive; inspect/redact before any sharing. If cleanup fails, inspect vendor sessions manually.
If a worker dies, an admin can use `runs.expire` after its lease ends; no automatic external retry occurs.

## 7. Mastra, Impeccable and Daytona

- **Mastra:** `src/mastra/index.ts` registers an actual local plan-validation workflow. No provider key is needed.
  Automatic LLM patch generation is not implemented; choose a model/provider and isolated proposal workspace later.
- **Impeccable:** installed locally; the Bun installation command is `bunx impeccable install --providers=opencode --scope=project --no-hooks --yes`.
  The next design task must select a visual direction via its new-work flow before dashboard code is built.
  No image generation, live-mode scripts, or remote design account has been enabled.
- **Skills:** upstream Mastra and Build Break are installed under `.agents/skills`, Impeccable and local safety skills
  under `.opencode/skills`. The installer flagged the upstream Mastra skill's risk scan; reviewed instructions include
  autonomous feedback reporting. `AGENTS.md` explicitly forbids such reporting/uploads without user authorization.
- **Daytona:** only `.devcontainer/devcontainer.json`, portable to a future environment. No SDK, API calls, or provisioned sandbox.
