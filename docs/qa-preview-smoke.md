# Automated signed-in smoke

The QA smoke signs into Nibie with a dedicated test account, sends one real Fast request, verifies the streamed reply survives reload, and archives the generated conversation.

Vercel-hosted preview deployments and the Preview Smoke workflow are retired. Use `npm run test:qa:smoke` with an explicit `E2E_BASE_URL` against a local Cloudflare preview (`npm run cf:preview`) or another signed-in target. The Vercel-specific `test:qa:preview` helper remains in the repository as a legacy tool only; no CI workflow runs it while the Vercel project is disabled.

## Commands

| Command | What it does |
| --- | --- |
| `npm run test:qa:smoke` | Supported signed-in Playwright smoke. Requires credentials. Uses `E2E_BASE_URL` when set (otherwise Playwright’s local default). |
| `npm run test:qa:preview` | Legacy Vercel-only helper (inactive). Auto-resolves the **exact** Vercel Preview for `git rev-parse HEAD`, waits until READY, then runs `test:qa:smoke` with `E2E_BASE_URL` set **only in the child process**. |
| `npm run test:qa:preview -- --settings` | Same legacy helper and signed-in fixture for Settings only. Blocks chat endpoints, verifies draft protection and two asynchronous keyboard saves, and captures the horizontal section tabs at 320/390px in dark/light themes. Restores the account's original response depth. Makes no model requests. |
| `npm run test:e2e` | General browser suite. Credential specs (including QA smoke) **skip** when credentials are absent. |

Do **not** wire these signed-in commands into PR Guard unless QA secrets are intentionally available for that job.

For Settings acceptance, run the signed-in Settings suite against an explicit local or staging target with the QA credentials. Narrow desktop Chromium captures do not replace physical-device or VoiceOver/TalkBack checks.

## Env contract

| Variable | Required for | Purpose |
| --- | --- | --- |
| `E2E_USER_EMAIL` | `test:qa:smoke` / `test:qa:preview` | Dedicated QA account email |
| `E2E_USER_PASSWORD` | `test:qa:smoke` / `test:qa:preview` | Dedicated QA account password |
| `E2E_BASE_URL` | `test:qa:smoke` (manual / local / explicit) | Exact target URL. Not required for `test:qa:preview` (set automatically for the child). Defaults to `http://localhost:3100` when unset for low-level smoke. |
| `VERCEL_TOKEN` | Legacy `test:qa:preview` | Vercel API token (or authenticate the Vercel CLI so its auth file is readable). Used to verify identity, list deployments, and optionally wrap smoke in `vercel env run`. Inactive while Vercel is disabled. |
| `VERCEL_ORG_ID` | Legacy `test:qa:preview` (Cloud) | Team/org id. Used with `VERCEL_PROJECT_ID` to bootstrap gitignored `.vercel/project.json` when it is missing. |
| `VERCEL_PROJECT_ID` | Legacy `test:qa:preview` (Cloud) | Project id for the retired **nibie** project (`habiibullahm/nibie-code`). |
| `VERCEL_OIDC_TOKEN` | Legacy protected Vercel previews | Short-lived token injected by `vercel env run`; sent only to the preview origin |

Provide secrets via Cursor Cloud / CI secret store or a gitignored local env file. Name the variables only in docs and `.env.example`. Do not commit credential values, OIDC tokens, or API tokens.

## Legacy: auto-resolve Vercel preview (`test:qa:preview`)

This path is inactive while the Vercel project is disabled. It is kept only for local tooling if a Vercel project is ever re-enabled.

1. Resolve project via `.vercel/project.json` **or** `VERCEL_ORG_ID` + `VERCEL_PROJECT_ID` (writes gitignored `.vercel/project.json`). Does **not** run interactive `vercel link` or switch projects.
2. Verify Vercel auth / project (expected name: `nibie`).
3. Resolve `HEAD` via `git rev-parse HEAD`.
4. Query Vercel deployments for that **exact** commit SHA (`meta-githubCommitSha`). Never picks “latest preview” or a blind branch alias.
5. Ignore production deployments even when they share the SHA.
6. Poll every ~7s (max ~5 min). `ERROR` / `CANCELED` fail immediately. Timeout fails clearly.
7. Prefer the immutable `https://<deployment>.vercel.app` URL; require READY + preview + SHA match.
8. For protected previews, pull short-lived `VERCEL_OIDC_TOKEN` via the env-pull API when absent, then spawn `test:qa:smoke` with `E2E_BASE_URL` (and OIDC) in the child env only. Safe logs include commit, deployment id, url, and state — never passwords, OIDC, or API keys.

```bash
# Cloud Agents: set VERCEL_ORG_ID, VERCEL_PROJECT_ID, VERCEL_TOKEN, E2E_USER_* secrets, then:
npm run test:qa:preview

# Or with an already-linked repo + CLI auth:
vc env run -- npm run test:qa:preview
```

`test:qa:preview` pulls a short-lived `VERCEL_OIDC_TOKEN` from the Vercel env-pull API (same source as `vercel pull`) and injects it into the smoke child only. That path works with Cloud project tokens that can list deployments but cannot call `/v2/user` (so `vc whoami` / `vercel env run` may fail). `VERCEL_TOKEN` is still required so the resolver can list deployments. Optional escape hatch: set `QA_PREVIEW_USE_VERCEL_ENV_RUN=1` to wrap smoke with `vercel env run` instead.

Diagnose CLI identity with:

```bash
vc whoami
```

Project tokens may return “User not found” for `whoami`; project + deployments API access is enough for preview resolve + OIDC pull.

## Legacy: protected Vercel previews (low-level)

Inactive while Vercel is disabled. If a Vercel project is re-enabled, keep Deployment Protection enabled.

When you already know the preview URL:

```bash
E2E_BASE_URL="https://<immutable-deployment>.vercel.app" vc env run -- npm run test:qa:smoke
```

The QA fixture reads `VERCEL_OIDC_TOKEN` and sends it as `x-vercel-trusted-oidc-idp-token` only to the target preview origin. It is not attached to Supabase or other third-party requests.

## Local smoke

For a local target, set `E2E_BASE_URL` and run the low-level harness:

```bash
E2E_BASE_URL=http://localhost:3000 npm run test:qa:smoke
```

No Vercel OIDC token is needed for localhost or a local Cloudflare preview. The command still requires `E2E_USER_EMAIL` and `E2E_USER_PASSWORD`.

## Expected result

The smoke proves:

1. the target deployment is reachable;
2. the QA account can sign in;
3. the authenticated workspace loads;
4. one real provider response streams successfully;
5. the conversation persists across reload;
6. the generated conversation is archived afterward.

The test consumes one Fast-mode credit when Fast is available.

## Schema changes on preview

A local Cloudflare preview uses the same Supabase database as production today. New tables from `drizzle/` are **not** created by PR Guard’s Integration DB + RLS job (local Docker only), and the external **Supabase Preview** check is skipped for this repo.

PRs that change `drizzle/**` must get a green **Preview app DB migration** check (`.github/workflows/preview-app-db-migration.yml`) so additive migrations (for example `0019_action_runs`) exist on the shared DB before local preview acceptance that depends on them. Shared DB apply requires the PR label `allow-shared-db-migrate` (or a manual `workflow_dispatch`) after SQL review — PR synchronize alone does not write.

## Skipped browser tests (`npm run test:e2e` without credentials)

A plain `npm run test:e2e` run without `E2E_USER_EMAIL` / `E2E_USER_PASSWORD` reports 24 skipped tests. Every one of them needs the dedicated signed-in Supabase test account, so none can run in credential-free CI. A skip is never acceptance: run these against a local stack or explicit signed-in target with the QA account before calling a related change verified.

Default CI does not set the credentials. Run `npm run test:qa:smoke` manually with QA credentials against the chosen target. Mocking Supabase auth in Playwright was considered and rejected: it would test less than the real flow.

### Needs the test account only (15 tests, no model requests)

These are the candidates to run first if a CI test account is ever provisioned.

| Spec | Tests | Extra requirement |
| --- | --- | --- |
| `settings-v2-account.spec.ts` | 9 | Two of them (memory edits, live owner usage) also need `E2E_SETTINGS_MEMORY_FIXTURE` with disposable local fixtures. The privacy export test asserts fixture content only when it is set. |
| `settings-preview.spec.ts` | 3 | None. `/api/chat` is aborted. Also run by `test:qa:preview -- --settings`. |
| `settings-persistence.spec.ts` | 1 | None. |
| `default-model-inheritance.spec.ts` | 1 | None. No provider calls. |
| `home.spec.ts` | 1 | None. |

### Needs the test account and a real provider (9 tests, spends money)

Run these only with explicit spend authorization.

| Spec | Tests | Why |
| --- | --- | --- |
| `last-turn.spec.ts` | 2 | Regenerate, edit and Stop/Retry against a real reply. |
| `retry-reconcile.spec.ts` | 3 | Stream drop, regenerate collision and Retry after Stop against a real reply. |
| `chat.spec.ts` | 1 | A real provider response survives refresh, reopen and a fresh sign-in. |
| `model-picker.spec.ts` | 1 | Sends a real chat request to verify the mode picker. |
| `room-onboarding.spec.ts` | 1 | Room onboarding drafts through the real AI provider. |
| `qa-smoke.spec.ts` | 1 | Sends one real Fast request (also `npm run test:qa:smoke`). |

### Accepted skips

All 24 stay skipped in credential-free runs by design. The skip messages in each spec name the credential or fixture needed.
