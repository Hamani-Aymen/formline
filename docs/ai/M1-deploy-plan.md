# Milestone 1 close-out and first deploy plan (Branch 1)

**Status:** draft for owner approval. Approving this plan does not authorize any commit, merge, deploy, spending or production database command. Each of those is a separate owner action (section 8).

**Classification:** non-trivial (touches deployment, the production database, hosting cost and `render.yaml`).

**Base:** `develop` at `8435649` (PR #4 merged: Milestone 1 modules 1 to 3). Work happens on a feature branch the owner creates from `develop`.

**Decision source.** Owner messages of 2026-12-22 (chat). The owner approved D-1, D-2, D-4 and D-5, and chose **free hosting only** for D-3 (overriding the pasted reviews, which suggested paid). Where a pasted review conflicts with the repository or Render's documentation, section 2 says so.

## 1. Decisions

| # | Decision | Status |
| - | -------- | ------ |
| D-1 | **Production migration and seed: manual, from the owner's workstation** (`prisma migrate deploy`, then `npm run seed`), through the database's **external** URL. The URL is entered through a hidden prompt into a session variable, never typed inline, never stored, and removed afterwards. No CI deploy workflow. This is plan `M1-module-3-plan.md` section 11, option D, chosen explicitly by the owner. | **Approved** (owner, 2026-12-22) |
| D-2 | `render.yaml` sets `autoDeployTrigger: off` on the web service, so a push cannot deploy before migrations are applied. | **Approved** (owner, 2026-12-22) |
| D-3 | **Free Render plans only** (web service and Postgres). No paid plan, no spending. The consequences are listed in section 3 and accepted by this decision. | **Approved: free only** (owner, 2026-12-22) |
| D-4 | **`SPEC.md` gets product-facing wording** (section 5, W3). Technical requirements and meaning stay unchanged. The repository describes Formline as a product; it carries no reference to session logs or to who the project is for. The owner reviews the full diff before committing. Git history keeps the old wording; history is not rewritten. | **Approved** (owner, 2026-12-22), with the W3 text revised below |
| D-5 | **README describes only what exists** (auth, demo account, architecture, local run, tests). It does not mention session logs. The live URL and demo credentials go in only after the live checks pass (section 7). It is extended in Branch 2. | **Approved** (owner, 2026-12-22) |

## 2. Facts checked against Render's documentation (2026-12-22)

Sources: `https://render.com/docs/free`, `https://render.com/pricing`, `https://render.com/docs/postgresql-creating-connecting`, `https://render.com/docs/blueprint-spec`.

| Fact | Effect on this plan |
| ---- | ------------------- |
| Free web services spin down after 15 minutes without traffic and take about one minute to spin up | A cold first load looks broken to a visitor. Accepted under D-3; handling in section 3 |
| Free Postgres expires 30 days after creation, has a 14-day grace period before deletion, and has no backups | Not used (D-3) |
| Free web service: 512 MB RAM, 750 free instance hours per workspace per month (one always-on service uses about 720), no persistent disk, may restart at any time | One service fits the monthly hours. Nothing is stored on the web service's disk (sessions are in PostgreSQL) |
| Free Postgres: 1 GB fixed, one free database per workspace, no backups, no connection pooling, may restart or go into maintenance at any time | The demo data is small. Loss is recoverable only by migrating and seeding again (the seed recreates the demo account and forms; user-created data is lost) |
| Reference only (not used): paid web `0.5c-512mb` $7/month, paid Postgres `0.1c-256mb` $6/month | Kept in case the owner changes D-3 later. A 1-GB `diskSizeGB` would be needed to keep storage cost low on the paid database |
| External connections are always TLS-encrypted and Render rejects `sslmode=disable`; the default allow list is `0.0.0.0/0` (valid credentials still required) | The workstation can reach the database. The runbook adds `sslmode=require` |
| `autoDeployTrigger: off` is a supported value (`commit`, `checksPass`, `off`) | D-2 |
| Pre-deploy commands are paid-only; free services cannot run one-off jobs or shell | Not applicable. D-1 is manual from the workstation anyway |

## 3. Free-plan consequences the owner accepts (D-3)

| Consequence | Handling |
| ----------- | -------- |
| **The database expires 30 days after creation.** After that it is inaccessible; 14 days later Render deletes it with its data. No backups | Create the database as close as possible to the day the link is sent. Write the creation date and the expiry date (creation plus 30 days) in the owner's notes. Before expiry the owner decides: upgrade that database, or create a new free one and run the runbook step 4 again (migrate, then seed). A new free database needs the web service's `DATABASE_URL` to point at it |
| **Cold start of about one minute** after 15 minutes without traffic; Render shows its own loading page meanwhile | The first visit after idle is slow. The README says so in one neutral sentence (proposed in section 6; the owner confirms the wording). The owner opens the URL a few minutes before sending it |
| The free web service can be restarted by Render at any time | Sessions are in PostgreSQL, so a restart does not sign users out |
| One free Postgres per workspace | If the workspace already has a free database, create the Formline database only after removing or upgrading the other one |
| Render notifies by email before expiry | Keep the account email monitored |

Cost: **$0**, if the Render creation screen shows $0 for both resources. If it shows any charge, stop and update this plan.

## 4. Scope of Branch 1

In scope: documentation close-out, `SPEC.md` wording, `render.yaml` hosting settings, `README.md`, a deploy runbook, live checks. Out of scope: any `src/` change, any new dependency, any migration, any workflow file, Milestone 2 and 3 features.

## 5. Work items

| ID | Work | Files | Needs separate approval |
| -- | ---- | ----- | ----------------------- |
| W1 | Fix the stale decision rows and paragraphs (DV6): D1, D6, D9, D22 and the 8.2, 8.3, S2 and S11 text, to match section 15.1 of that plan | `docs/ai/M1-module-3-plan.md` | No (documentation only, listed in the remediation plan) |
| W2 | Record Module 3 slice 5 evidence, including the 2026-12-21 agent and owner runs already written in the remediation plan | `docs/ai/M1-verification.md` | **Yes**, per remediation plan step 6 |
| W3 | Product-facing `SPEC.md` wording, with no session-log references. Proposed text below | `SPEC.md` | Diff review (D-4) |
| W4 | `render.yaml`: add `autoDeployTrigger: off` to the web service. Both plans stay `free` (D-3). Nothing else changes | `render.yaml` | Approved (D-2, D-3) |
| W5 | README for the current state (section 6) | `README.md` | Included |
| W6 | After live checks pass: add live URL and demo credentials to the README | `README.md` | Included, as a second small change |
| W7 | Final whole-Milestone-1 review (static read of the merged auth module against `SPEC.md` Module 3 and the verification doc) | none | n/a |

### W3 proposed `SPEC.md` text

The repository must read as a client-facing product. Session logs are not part of it and are not mentioned in it. Every line below that mentions session logs is removed, not reworded. These are proposals; the final diff is shown before anything else happens.

| Where in `SPEC.md` | Current | Proposed |
| ------------------ | ------- | -------- |
| Section 1, first bullet | "Build a working, client-ready MVP of **Formline**, ..." | "Build a working MVP of **Formline**, ..." |
| Section 1, "Audience" | "... and inspect the responses. The public GitHub repo and AI session logs are part of the delivery." | "... and inspect the responses." (the last sentence is deleted) |
| Section 1, last paragraph | "Owner-approved decisions in this file override the original brief where they differ. Those overrides are listed in [Locked decisions]..." | "Owner-approved decisions in this file take precedence over earlier drafts where they differ. They are listed in [Locked decisions]..." (I check section 9's opening text first so the sentence stays true) |
| Section 5, Module 1 scaffold list | "... `.github/pull_request_template.md`, `session-logs/.gitkeep`. `AGENTS.md` already exists." | "... `.github/pull_request_template.md`. `AGENTS.md` already exists." |
| Section 5, Milestone 4, README bullet | "... testing instructions, and link to `session-logs/`." | "... and testing instructions." |
| Section 6 heading | "Delivery checklist" | "Release checklist" |
| Section 6, item 3 | "AI agent session logs: sanitized, owner-reviewed exports in `session-logs/` ..." | Deleted. Items renumber |
| Section 6, item 4 | "Short written description: What Formline is, how it works, which features were chosen and why, and what would be built next (...)" | "README: what Formline is, how it works, and what is planned next (conditional logic, custom themes, webhooks/email notifications, file uploads, team workspaces)." |

Anchors: before editing I search for links to `#6-delivery-checklist`; if any exist they are updated in the same change.

**Session-log leftovers outside W3 (listed, not changed by this plan; each needs the owner's OK):**

| File | Line | Content | Note |
| ---- | ---- | ------- | ---- |
| `AGENTS.md` | 76 | "Session logs, when added, must be sanitized and owner-reviewed before commit" | Contradicts the new rule that logs are not in the repository |
| `AGENTS.md` | 77 | "Keep product docs free of job-application language" | Hints at the context; keep, reword or delete is the owner's call |
| `session-logs/.gitkeep` | n/a | Empty folder kept in git | Deleting it is a git change the owner makes |
| `.dockerignore` | 22 | `session-logs` | Harmless; becomes a dead entry |

## 6. README outline (current state only)

1. What Formline is (one paragraph; says forms are not built yet).
2. Status: Milestone 1 (auth, demo account, deploy) done; forms builder and public forms planned.
3. Live demo: URL and credentials, **added by W6 only after section 7 passes**. Note that the demo account is shared and public (`SECURITY.md`). Proposed sentence for the free plan (owner confirms or edits): "The demo runs on a free hosting plan; the first visit after a period of inactivity can take about a minute to load."
4. Architecture: one container; Express serves the built Angular app; PostgreSQL 16; server sessions in `__Host-` cookies; link to `SPEC.md`.
5. Run locally with Docker (`docker compose up`), with the Compose origin note: use `http://localhost:3000`, not `127.0.0.1` (remediation plan R-D7).
6. Tests and checks: the server and client commands from `M1-verification.md`.
7. Link to the docs under `docs/`.

No mention of session logs or of who requested the project.

## 7. First deploy runbook (the owner runs every command)

Order, because Render deploys the branch it is linked to:

1. Branch 1 changes are reviewed and merged by PR into `develop`, then `develop` into `main` (CI `verify` green). The owner does the git work.
2. In Render: **New > Blueprint**, repository `Hamani-Aymen/formline`, branch `main`. Read the price preview; it must show $0 (section 3). Create it. The first deploy starts; the app answers `/api/health`, but sign-in does not work until step 4 (no tables yet).
3. In the database page, copy the **External Database URL** (not the Internal one).
4. Migrate and seed. PowerShell, working directory `c:\dev\formline\server`:

```powershell
# Hidden prompt: the URL is not echoed and does not enter shell history.
$s = Read-Host "Render EXTERNAL database URL" -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new("", $s).Password
if ($env:DATABASE_URL -notmatch "sslmode=") { $env:DATABASE_URL += "?sslmode=require" }
```

Target check. This prints the host and database name Prisma will use, never the password. It must show a `*.render.com` host and not `localhost` or `127.0.0.1`. If it shows anything else, stop and run the cleanup below:

```powershell
npx prisma migrate status
```

Apply and seed:

```powershell
npm run prisma:migrate
npm run seed
npx prisma migrate status
```

Always clean up, also after a failure (closing the terminal also drops it):

```powershell
Remove-Item Env:DATABASE_URL
```

What these do: `migrate status` before applying shows the target and the pending migrations; `prisma:migrate` is `prisma migrate deploy` (applies committed migrations only, never creates or resets); `seed` creates the demo account and the two demo forms and is idempotent (safe to re-run); the final `migrate status` should say the schema is up to date.

Why the shell variable wins: `server/prisma7.config.ts` and `server/src/env.ts` load the root `.env` with `dotenv` and no `override`, so a variable already set in the session is kept. This is the default dotenv behavior, not something I observed at the pinned version; the target check above is the real safeguard.

`sslmode=require` with `pg` 8.23.1 and with Prisma's migration engine is **unverified**. If the first command fails with a TLS error, paste the error (it contains no secret) and I diagnose it.

5. Run the live checks (below). Then W6, a small PR for the README.
6. Record the database creation date and its expiry date (section 3).
7. If you recreate the database later (for example after the free database expires), step 4 must be run again against the new database: migrate, then seed.

**If a command fails.** `migrate deploy` stops on the failing migration and records it. On a brand-new empty database the simplest recovery is for the owner to delete and recreate the database in the dashboard and start step 4 again. Do not use `migrate resolve` or `migrate reset` on assumption; see `M1-module-3-plan.md` 11.4 for the inspection-first rule. A failed `seed` can simply be run again.

**Rollback of the first deploy.** There is no earlier version to return to. If the live checks fail, suspend or delete the Render service and database in the dashboard (owner action) and fix on a branch.

### Live checks (all on the HTTPS URL, in a clean browser profile)

| ID | Check | Pass criterion |
| -- | ----- | -------------- |
| L1 | `GET /api/health` | `200`, `{"status":"ok","database":"up"}` |
| L2 | `/` and `/login` load | Page renders; no console errors; no CSP violation |
| L3 | **Use Demo Account**, then Sign in | Fields prefilled, not auto-submitted; lands on `/dashboard` showing the demo user |
| L4 | Reload `/dashboard` | Still signed in |
| L5 | Logout, then open `/dashboard` | Redirected to `/login` |
| L6 | Wrong password | Stays on `/login`, generic error |
| L7 | Register a new user | Lands on `/dashboard`; reload keeps the session |
| L8 | Cookie in browser dev tools | `__Host-formline_session`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain` |
| L9 | Origin guard: a cross-origin `POST /api/auth/login` | `403 ORIGIN_NOT_ALLOWED` (command prepared when we get here) |
| L10 | Render logs during L1 to L9 | No `5xx`, no startup errors, no secrets printed |
| L11 | Proxy trust (`TRUST_PROXY_HOPS=1`): about 11 wrong-password logins from your machine with a throwaway email, then one sign-in from another network (phone data) | Your machine gets `429` after the limit and the other network still signs in. If both get `429`, the limiter sees Render's proxy address; stop and report. This locks your own IP for 15 minutes |
| L12 | First request after more than 15 minutes idle | Expected on the free plan: Render's loading page for about a minute, then the app. Record the observed wait; no pass or fail |

The README gets the live URL and credentials only after L1 to L10 pass; L11 and L12 are recorded either way.

## 8. What this plan does not authorize

- Any commit, push, PR, merge or branch creation (owner only).
- Creating Render resources. D-3 allows free plans only; the owner confirms $0 in the dashboard.
- Running the section 7 commands. The owner runs them.
- `src/` changes, new dependencies, migrations, workflow files.
- Rewriting git history.

## 9. Not verified (when this plan was written)

- That `render blueprints validate` accepts the new `render.yaml` (run it after W4).
- That Render's Docker build succeeds within its build limits (CI's `docker build` passed, Render's builder is not the same machine).
- That `CLIENT_ORIGIN` from `RENDER_EXTERNAL_URL` equals the URL visitors use (validated in the Blueprint only; L9 checks it live).
- The TLS behavior in section 7.
- Whether the Blueprint's `plan: free` database can be created if the workspace already has a free database (section 3).

## 10. Branch 2 (separate, not started)

One combined Milestone 2 plus 3 plan: forms API, builder, public form and submission, responses table, CSV export, dashboard. First step is checking that the schema already in `server/prisma/schema.prisma` and the existing migration need no change. No `src/` work starts until that plan is approved.
