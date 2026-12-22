# Milestone 1 close-out and first deploy plan (Branch 1)

**Status:** revised draft for owner approval. Approving this plan does not authorize any commit, merge, deploy or production database command. Each is a separate owner action (section 8).

**Classification:** non-trivial (touches deployment, the production database and `render.yaml`).

**Base:** `develop` at `8435649` (PR #4 merged: Milestone 1 modules 1 to 3). Work happens on a feature branch the owner creates from an up-to-date `develop`.

**Decision source:** owner messages in chat, 2026-12-22. Where an outside review conflicted with the repository or Render's documentation, the repository and the documentation won.

## 1. Decisions

| # | Decision | Status |
| - | -------- | ------ |
| D-1 | **Production migration and seed are manual, from the owner's workstation** (`prisma migrate deploy`, then `npm run seed`), through the database's **external** URL. The URL is entered through a hidden prompt into a session variable, never typed inline, never stored, and removed afterwards. No CI deploy workflow. This is `M1-module-3-plan.md` section 11, option D, chosen explicitly by the owner. | Approved (owner, 2026-12-22) |
| D-2 | `render.yaml` sets `autoDeployTrigger: "off"` on the web service, so a push cannot deploy before migrations are applied. **From then on every deploy is manual** (section 7, "Deploys after the first"). Blueprint **Auto Sync** is a separate setting and is also turned off after creation (section 7, step 2). | Approved (owner, 2026-12-22); the Auto Sync step is a runbook consequence of the same decision |
| D-3 | **Free Render plans only** (web service and Postgres). No paid plan. Consequences in section 3. | Approved (owner, 2026-12-22) |
| D-4 | **The repository describes Formline as a product.** `SPEC.md` wording is edited to product-facing language (W3). Technical requirements and meaning stay unchanged. The owner reviews the full diff in chat before anything is committed. Git history keeps the old wording; history is not rewritten. | Approved (owner, 2026-12-22) |
| D-5 | **README describes only what exists**: authentication, demo account, architecture, local run, tests. The live URL and demo credentials go in only after the live checks pass. It is extended in Branch 2. | Approved (owner, 2026-12-22) |

## 2. Facts checked against Render's and Prisma's documentation (2026-12-22)

Sources: `https://render.com/docs/free`, `https://render.com/pricing`, `https://render.com/docs/postgresql-creating-connecting`, `https://render.com/docs/blueprint-spec`.

| Fact | Effect on this plan |
| ---- | ------------------- |
| Free web service: spins down after 15 minutes without traffic, about one minute to spin up; 512 MB RAM; no persistent disk; Render may restart it at any time | Accepted (D-3). Sessions are stored in PostgreSQL, so a restart does not sign users out |
| Free web service hours: 750 free instance hours per **workspace** per calendar month | One always-on service uses about 720. The allowance is shared with every other free service in the workspace |
| Free Postgres: 1 GB fixed, **expires 30 days after creation**, 14-day grace period, then deleted with its data; no backups; no connection pooling; one free database per workspace; may restart or go into maintenance at any time | **This is the database the deploy uses.** Handling in section 3 |
| Hobby workspace includes 5 GB outbound bandwidth and 500 build-pipeline minutes per month, shared by the workspace | Section 3, spend safeguard |
| Free services cannot run a pre-deploy command, one-off jobs or a shell | Not needed: D-1 is manual from the workstation |
| `fromDatabase` with `property: connectionString` is the URL "for connecting over the private network" (Blueprint spec) | `render.yaml` already gives the web service the **internal** URL. The external URL is for the workstation only |
| External connections are always TLS-encrypted and Render rejects `sslmode=disable`; the default IP allow list is `0.0.0.0/0` (valid credentials still required) | The workstation can reach the database. The runbook forces `sslmode=require` (replacing any existing value) |
| Render documents "service-initiated traffic" (for example to an external database) as a possible reason to suspend a free web service | The deployed service uses the internal URL only |
| `render.yaml` already pins `postgresMajorVersion: "16"`; Render's default for a new database is 18 | The pin stays. It matches CI and Compose (`postgres:16`) |
| `autoDeployTrigger` accepts `commit`, `checksPass`, `off`. In YAML an unquoted `off` is a boolean, so the value is written `"off"` (the Blueprint spec's own example quotes it) | D-2, W4 |
| Blueprint **Auto Sync** is separate: by default Render updates affected resources every time Blueprint changes are pushed to the linked branch. It is turned off on the Blueprint's Settings page ("Auto Sync: No"), and a sync is then triggered with "Manual sync" | Runbook step 2 and "Recreating the database" |
| Manually deleting a Blueprint-managed resource does not remove it from the Blueprint; the next sync recreates it | "Recreating the database" uses a manual Blueprint sync instead of creating an unrelated database by hand |
| `prisma migrate status` is a state check, not a target check; on a database that has no migration table it can exit with code 1 | The runbook uses a separate read-only target check (section 7) |

## 3. Free-plan consequences and spend safeguard (D-3)

| Consequence | Handling |
| ----------- | -------- |
| **The database expires 30 days after creation**, is deleted 14 days later, and has no backups | Create the database as close as possible to the day the demo is needed. Write down the creation date and the expiry date (creation plus 30 days). Before expiry the owner either upgrades that database or recreates it (section 7, "Recreating the database") |
| **Cold start of about one minute** after 15 minutes idle; Render shows its own loading page | Accepted. The README states it in one neutral sentence (section 6). Open the URL a few minutes before use |
| One free Postgres per workspace | If the workspace already has a free database, remove or upgrade it first. Whether the Blueprint creation fails in that case is unverified |
| Shared allowances (750 hours, 5 GB bandwidth, 500 build minutes) | Check the Billing page's "Monthly Included Usage" before and after the first deploy |

**Zero-spend safeguard.** A $0 creation preview does not guarantee $0 later. Per Render's documentation, when included bandwidth is used up Render bills the extra (listed at $0.15/GB) if a payment method exists, and otherwise suspends the free services for the rest of the month; when build minutes are used up it bills unless the workspace has no payment method or has reached its spend limit, and otherwise disables new builds. The documented spend limit is described for build minutes only; nothing I read says it caps bandwidth charges. Therefore:

1. **For a strict $0 arrangement, do not link a payment method** to the workspace (whether Render lets you create the free resources without one is unverified).
2. **If a payment method is already linked and cannot be removed, stop before creating any resource** until the owner explicitly accepts the possibility of bandwidth overage charges. A spend limit is not a general spending cap.
3. If the creation screen shows any charge, stop and update this plan.
4. Incidental hosting charges are not authorized by D-3.

## 4. Scope of Branch 1

In scope: documentation close-out, `SPEC.md` wording, one `render.yaml` line, `README.md`, a deploy runbook, live checks. Out of scope: any `src/` change, any new dependency, any migration, any workflow file, Milestone 2 and 3 features.

## 5. Work items

| ID | Work | Files | Needs separate approval |
| -- | ---- | ----- | ----------------------- |
| W1 | Fix the stale decision rows and paragraphs (DV6): D1, D6, D9, D22 and the 8.2, 8.3, S2 and S11 text, to match section 15.1 of that plan | `docs/ai/M1-module-3-plan.md` | No (documentation only, listed in the remediation plan) |
| W2 | Record Module 3 slice 5 evidence, including the 2026-12-21 runs already written in the remediation plan | `docs/ai/M1-verification.md` | **Yes**, per remediation plan step 6 |
| W3 | Product-facing wording in `SPEC.md` sections 1, 5 and 6, plus the matching lines in `AGENTS.md` and `.dockerignore`. The exact before and after is shown to the owner in chat; this file does not repeat it | `SPEC.md`, `AGENTS.md`, `.dockerignore` | Diff review (D-4) |
| W4 | `render.yaml`: add `autoDeployTrigger: "off"` to the web service. Both plans stay `free`. The database keeps `postgresMajorVersion: "16"` | `render.yaml` | Approved (D-2, D-3) |
| W5 | README for the current state (section 6) | `README.md` | Included |
| W6 | After live checks L1 to L10 pass: add the live URL and demo credentials to the README | `README.md` | Included, as a second small change |
| W7 | Final whole-Milestone-1 review: static read of the merged auth module against `SPEC.md` Module 3 and the verification doc | none | n/a |

Findings from searches of other tracked files are reported to the owner in chat, not recorded here.

## 6. README outline (current state only)

1. What Formline is (one paragraph; says the form builder is not built yet).
2. Status: authentication and demo data are implemented; the form builder and public forms are planned. **No claim that the service is deployed until L1 to L10 pass.**
3. Live demo: URL and credentials, added by W6 only after the live checks pass. The demo account is shared and public (`SECURITY.md`). Proposed sentence for the free plan (owner confirms or edits): "The demo runs on a free hosting plan; the first visit after a period of inactivity can take about a minute to load."
4. Architecture: one container; Express serves the built Angular app; PostgreSQL 16; server sessions in `__Host-` cookies; link to `SPEC.md`.
5. Run locally with Docker (`docker compose up`), with the Compose origin note: use `http://localhost:3000`, not `127.0.0.1` (remediation plan R-D7).
6. Tests and checks: the server and client commands from `M1-verification.md`.
7. Links to the documents under `docs/`.

## 7. First deploy runbook (the owner runs every command)

**Before branching**, make sure the base is current (the owner runs these):

```powershell
git checkout develop
git pull --ff-only
git log -1 --oneline
```

Expect `8435649` at the top unless something newer was merged. Then create the branch.

**Order**, because Render deploys the branch it is linked to:

1. Owner decision (2026-12-22): the first deploy comes from the Branch 1 feature branch `docs/m1-closeout-and-deploy`, so the live checks and the README live URL (W6) land on the same branch before it merges. The branch is pushed. The owner does the git work and the Render steps.
2. In Render: **New > Blueprint**, repository `Hamani-Aymen/formline`, branch `docs/m1-closeout-and-deploy`. The price preview must show $0 (section 3). Create it. The first deploy starts; the app answers `/api/health`, but sign-in does not work until step 4 (no tables yet). **Then open the Blueprint's Settings page and set Auto Sync to No.** From then on, changes to `render.yaml` reach Render only through "Manual sync" on the Blueprint's page.
3. In the database page, copy the **External Database URL** (not the Internal one). The web service already uses the internal URL through `render.yaml`.
4. Migrate and seed. PowerShell, working directory `c:\dev\formline\server`.

Set the URL without echo or history, and force `sslmode=require`: any existing `sslmode` value (including `disable`) is replaced, and the parameter is added with `?` or `&` when absent:

```powershell
$s = Read-Host "Render EXTERNAL database URL" -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new("", $s).Password
Remove-Variable s
if ($env:DATABASE_URL -match "sslmode=") {
  $env:DATABASE_URL = $env:DATABASE_URL -replace "sslmode=[^&]*", "sslmode=require"
} else {
  $sep = if ($env:DATABASE_URL.Contains("?")) { "&" } else { "?" }
  $env:DATABASE_URL = "$($env:DATABASE_URL)${sep}sslmode=require"
}
```

**Target check (read-only; prints host and database name only, never credentials).** Both lines must show a `*.render.com` host and the SQL database name from the database's Info page, and must not show `localhost` or `127.0.0.1`. The SQL database name is a separate field from the Render resource name (`formline-db`); compare against the Info page's Database field, not the resource name. If either does not, stop and run the cleanup below.

```powershell
# What the shell variable holds:
$u = [System.Uri]$env:DATABASE_URL; "{0}  /  {1}" -f $u.Host, $u.AbsolutePath.TrimStart("/")
# What the project's own dotenv call resolves (same call as server/src/env.ts and prisma7.config.ts):
node --eval "require('dotenv').config({ path: '../.env', quiet: true }); const u = new URL(process.env.DATABASE_URL); console.log(u.host + '  /  ' + u.pathname.slice(1))"
```

The second line proves, with the installed `dotenv`, that the root `.env` does not override the session variable. If it shows the local database, stop.

**Expected state before migrating.** `npx prisma migrate status` is informational. On a brand-new database it reports pending migrations and **may exit with a non-zero code**; that is expected and is not a failure. Do not use its exit code, and do not rely on it to prove the target (the check above does that).

```powershell
npx prisma migrate status
npm run prisma:migrate
npm run seed
npx prisma migrate status
```

What these do: `prisma:migrate` is `prisma migrate deploy` (applies the committed migrations only; never creates or resets); `seed` creates the demo account and the two demo forms and is idempotent; the final `migrate status` should report the schema as up to date (exit 0).

**Always clean up**, also after a failure (closing the terminal also drops the variable):

```powershell
Remove-Item Env:DATABASE_URL
Remove-Variable s -ErrorAction SilentlyContinue
```

`sslmode=require` with `pg` 8.23.1 and with Prisma's migration engine is **unverified**. If a command fails with a TLS error, paste the error (it contains no secret) and the cause is diagnosed from it.

5. Run the live checks (below), then W6 (a small README PR).
6. Record the database creation date and its expiry date (section 3).

**Repoint to `main` after the merge.** Branch 1 merges by PR into `develop`, then `develop` into `main` (CI `verify` green). After that merge, change the Blueprint's branch to `main` in its Render settings before the feature branch is deleted; otherwise Render loses its deploy source. This Render setting was not checked against Render's documentation when this was written; confirm it in the dashboard, and record the result here if it differs.

**Deploys after the first.** With `autoDeployTrigger: off`, pushing to `main` deploys nothing. After each merge to `main` the owner runs a manual deploy of the latest commit in the Render dashboard and confirms the live commit equals the head of `main`. Any change that adds a migration is applied first with the step 4 commands, then deployed. (Milestones 2 and 3 are expected to need no migration; Branch 2's plan confirms that.)

**Recreating the database** (for example after the free database expires). The old database's data is lost; users who registered on it are lost, the demo account and demo forms come back from the seed.

The database is Blueprint-managed. Render documents that deleting a Blueprint-managed resource by hand does not remove it from the Blueprint, and the next Blueprint sync recreates it. So the replacement comes from the existing Blueprint, not from an unrelated database created by hand (the web service's `fromDatabase` reference would not follow that).

1. Owner confirms nothing on the old database is needed, then deletes it in the dashboard (only one free database is allowed per workspace).
2. On the Blueprint's page, click **Manual sync** (Auto Sync is off) to recreate the database declared in `render.yaml`.
3. Verify the replacement: plan Free, PostgreSQL 16, region the same as the web service. Note its new creation date and expiry date.
4. Open the web service's **Environment** page and verify that `DATABASE_URL` resolves to the replacement's **internal** connection string (read the value; do not assume it repointed).
5. Copy the replacement's **External Database URL** for the workstation.
6. Run step 4 above: target check, migrate, seed, cleanup. Compare the target check with the replacement's own Info page (host and SQL database name can differ from the old database).
7. Trigger a manual deploy of the web service so it reconnects.
8. Re-run L1 to L7.

**If a command fails.** `migrate deploy` stops on the failing migration and records it. On a brand-new empty database the simplest recovery is for the owner to delete and recreate the database and start step 4 again. Do not use `migrate resolve` or `migrate reset` on assumption; see `M1-module-3-plan.md` 11.4 for the inspection-first rule. A failed `seed` can simply be run again.

**Rollback of the first deploy.** There is no earlier version to return to. If the live checks fail, suspend or delete the Render service and database in the dashboard (owner action) and fix on a branch.

### Live checks (all on the HTTPS URL, in a clean browser profile)

Run L1 to L11 first. **Run L12 last**: it deliberately locks your own IP out of login for 15 minutes.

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
| L11 | First request after more than 15 minutes idle | Expected on the free plan: Render's loading page for about a minute, then the app. Record the observed wait; no pass or fail |
| L12 | Proxy trust (`TRUST_PROXY_HOPS=1`): about 11 wrong-password logins from your machine with a throwaway email, then one sign-in from another network (phone data) | Your machine gets `429` after the limit and the other network still signs in. If both get `429`, the limiter sees Render's proxy address; stop and report |

The README gets the live URL and credentials only after L1 to L10 pass; L11 and L12 are recorded either way.

## 8. What this plan does not authorize

- Any commit, push, PR, merge or branch creation (owner only).
- Creating Render resources. D-3 allows free plans only; the owner confirms $0 in the dashboard.
- Running the section 7 commands. The owner runs them.
- `src/` changes, new dependencies, migrations, workflow files.
- Rewriting git history.

## 9. Not verified (when this plan was written)

- That `render blueprints validate` accepts the edited `render.yaml` (run it after W4).
- That Render's Docker build succeeds within its limits (CI's `docker build` passed; Render's builder is a different machine).
- That `CLIENT_ORIGIN` from `RENDER_EXTERNAL_URL` equals the URL visitors use (validated in the Blueprint only; L9 checks it live).
- The TLS behavior in section 7.
- Whether free resources can be created without a payment method, and whether a spend limit of zero exists (section 3).
- Whether a Blueprint creation succeeds when the workspace already has a free database (section 3).
- The exit code of `prisma migrate status` on a fresh database at Prisma 7.10.1 (the plan treats it as non-authoritative either way).

## 10. Branch 2 (separate, not started)

One combined Milestone 2 plus 3 plan: forms API, builder, public form and submission, responses table, CSV export, dashboard. First step is checking that the schema already in `server/prisma/schema.prisma` and the existing migration need no change. No `src/` work starts until that plan is approved. Each merge to `main` is followed by a manual deploy (section 7).
