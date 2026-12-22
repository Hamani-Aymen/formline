# Module 3 remediation plan

**Status:** Steps 1 to 5 are implemented and verified by the owner's runs (see the status notes after section 5), except DV6 (stale rows in `M1-module-3-plan.md`), which is still open. Step 6 is the owner's acceptance.

**Base:** feature branch `feat/m1-module-3-auth-shell`, branch base `a4ce2a6` (merge-base with `develop`). Module 3 slices 1 to 4 are committed. This plan covers corrective commits on top of them.

**Classification:** non-trivial (touches authentication, sessions, cookies, rate limits, the client auth flow and the module layout).

**Sources.** Findings come from owner-pasted reviews (Claude, ChatGPT) and a code audit. Each one below was checked against the repository, the installed library source or the chat record; evidence is in the "Evidence" column. Items the reviews raised that were wrong are listed in section 7 so they are not re-opened. `docs/ai/audit-coverage-matrix.md` is a separate audit record; Module 3 does not consume its open items, only the ones listed here.

## 1. Owner decisions and proposals for this remediation (2026-12-21)

| # | Status | Decision |
| - | ------ | -------- |
| R-D1 | **Approved** (owner selected option B in chat) | Auth module layout: **Option B**. Routes (HTTP), service (use cases), repositories (Prisma only), inside `server/src/auth/`. The existing `SessionStore` port stays. Done after the correctness fixes and after S12 and the session tests are green, as its own change, with the same tests green. Not option C. |
| R-D2 | **Approved** (owner selected "documentation-only plan first") | Deliver this remediation plan first, then wait for owner approval before any source change. |
| R-D3 | **Approved** (owner selected the accurate wording) | Approval record wording: the owner authorized slices 1 to 4 in chat and told reviewers not to enforce the commit-hash prerequisite; no hash was supplied; slice 4 covers `Dockerfile`, `docker-compose.yml`, `render.yaml` and `env.ts`; D16 and the D20 benchmark stay out. (Applied to `M1-module-3-plan.md`, lines 12 and 938.) |
| R-D4 | **Approved** (owner selected "yes") | `AGENTS.md` gets a narrow architecture rule (applied, "Implementation" section). |
| R-D5 | **Approved** (owner selected "keep") | D20 stays as approved (the per-IP login limiter keeps counting `400`). The lockout risk is reduced by client-side checks, not by changing the server rule. |
| R-D6 | Follows approved D14 | `@angular/forms` stays out. Client validation is plain TypeScript. |
| R-D7 | **Approved** (owner delegated the technical choice to the agent recommendation in chat, 2026-12-21) | Compose is documented as reachable at `http://localhost:3000` only; `127.0.0.1:3000` gets `403` by design (D10 unchanged). Supporting both origins would change D10 and needs an explicit owner decision. |
| R-D8 | **Approved: owner runs every command** (owner answered "none") | Terminal commands follow `AGENTS.md` and `manual-terminal-execution.mdc`. The agent prepares commands and the owner runs them and pastes the output. Read-only git by the agent is allowed (`git-readonly.mdc`). Git writes stay banned. |
| R-D10 | **Approved** (owner answered "go") | Step 1 (client fixes) is authorized alone. Steps 2 to 6 each need their own approval. |
| R-D11 | **Approved** (owner answered "500") | O6: when `req.ip` is undefined in the rate limiter, the request fails closed with `500`. Applied in step 3. |
| R-D9 | **Approved** (owner: "it was already approved", delegated, chat 2026-12-21) | Registration does not remove a session the browser already holds; only login does (D4(b) as approved). Recorded as accepted behaviour. |

## 2. Deviations from approved text (written record)

| # | Approved text | What was implemented | Resolution |
| - | ------------- | -------------------- | ---------- |
| DV1 | Test S12 "kept as written" (`M1-module-3-plan.md` 13.2, 15.1): two real connections, `SHOW transaction_isolation`, single-statement shape from the query log | Not written. Substituted: concurrent requests plus wrapped-store tests | Write S12 as approved (step 2). The substitute tests stay as extra coverage and are not a replacement. |
| DV2 | Plan section 10: a failed logout keeps the UI signed in and shows a generic error | `AuthService.logout()` clears state in `finally`; the dashboard swallows the error and navigates | Fix the code (step 1). |
| DV3 | D1: request id "included in server log lines" | Logged only in the 500 handler; there is no access log | Open questions O1a and O1b. |
| DV4 | D1: `X-Request-Id` "on API responses" | Set on every response, including static files | Restrict to `/api` in step 3. This does not depend on O1; it only restores the approved text. |
| DV5 | Angular production build change was `inlineCritical: false` | `angular.json` also has `"fonts": false` | Revert unless a concrete need appears (step 5). |
| DV6 | Stale decision rows | D1, D6, D9, D22 rows in the decision register (and the plan text that still describes the old D9 and D22 behaviour in 8.2, 8.3 and the S2 and S11 test rows) still show the old recommendations | Update them to match 15.1 (step 5). |
| DV7 | CI `npm audit` (server) must pass | The first CI run that reached it (2026-12-21) failed on two high findings: `mysql2 <=3.24.6` (GHSA-f763-mv98-7rv9, SQL injection under MySQL `NO_BACKSLASH_ESCAPES`) pulled in by the `prisma` CLI devDependency, which pins `mysql2` at exactly `3.24.4`. This is a development-tool dependency (the Prisma CLI's MySQL support), not part of the application runtime, and Formline uses PostgreSQL only, so the code path is not reachable here. First patched `mysql2` release: 3.25.0 | `server/package.json` `overrides` now has `"prisma": { "mysql2": "3.27.0" }`; the lockfile changes only `mysql2` (and drops the now-unused `named-placeholders`). `npm audit` reports 0 vulnerabilities for server and client on the lockfiles. Remove the override once a `prisma` release depends on a patched `mysql2`. |

## 3. Findings (fixed in steps 1 to 5)

Confirmed findings are F1 to F16. They include functional defects, configuration weaknesses, architectural findings (F14, F15) and a documentation defect (F16). F17 and F18b are preventive. F18a and F19 are quality fixes.

| ID | Finding | Evidence |
| -- | ------- | -------- |
| F1 | Login validation errors are never rendered | `login.page.ts` renders only `errors().form`; `toFormErrors` puts validation issues in `email` and `password` |
| F2 | Failed logout presented as success | see DV2 |
| F3 | `initFailed` never resets | `auth.service.ts` sets it only to `true` |
| F4 | Startup `/me` has no timeout and blocks bootstrap | `provideAppInitializer` returns the `initialize()` promise |
| F5 | `Retry-After` overwritten with the full window | `express-rate-limit/dist/index.cjs:1102-1105` already sets an accurate `Retry-After`; `rate-limits.ts` `rateLimited()` replaces it |
| F6 | `dummyHash` optional but login needs it | `AppOptions.dummyHash?`; login throws a plain `Error` after the DB lookup |
| F7 | Login deletes the old session before creating the new one in separate statements | `auth/routes.ts` login handler |
| F8 | `req.ip ?? ""` can merge clients into one bucket | `rate-limits.ts` pair key |
| F9 | Any unique violation is reported as "email already registered" | `isUniqueViolation` in `auth/routes.ts` does not check the constraint |
| F10 | Zod internal issue codes leak into the API (`INVALID_FORMAT`, `TOO_SMALL`) | `schemas.ts` `issue.code.toUpperCase()` |
| F11 | Blank or malformed login submits are sent to the server and burn the shared IP budget | `login.page.ts` has `novalidate` and no checks; `rate-limits.ts` counts `400` |
| F12 | Production start with no `client/` folder serves 404 everywhere with no warning | `index.ts` `staticDir`; `mountStatic` does not check |
| F13 | `CLIENT_ORIGIN` accepts URLs with a path | `env.ts` `z.string().url()`; guard uses `.origin`, CORS uses the raw string |
| F14 | `res.locals` values read with `as` casts | `auth/routes.ts`, `auth/require-auth.ts` |
| F15 | `password-policy.ts` imports `ApiError` | `password-policy.ts` line 1 |
| F16 | Stale `docker run` instructions without `CLIENT_ORIGIN` | `docs/ai/M1-verification.md:158`; the image sets `NODE_ENV=production` |
| F17 | Preventive: static cache policy says "hashed" but checks only `index.html` | `app.ts` `mountStatic`. Not a current bug: today the build output contains only `index.html`, `main-*.js`, `styles-*.css` |
| F18a | Accessibility gaps: no page titles, no `aria-invalid` or `aria-describedby` on errors, no focus handling, weak focus indicator | `pages/*.ts` templates |
| F18b | Preventive tooling gap: no Angular template or accessibility lint | `client/eslint.config.js` has only the `typescript-eslint` presets. Adding `angular-eslint` is a new devDependency and needs its own owner approval |
| F19 | Client lint prints `MODULE_TYPELESS_PACKAGE_JSON` on every run | `client/eslint.config.js` uses ES module syntax in a package with no `"type"`; renaming to `eslint.config.mjs` removes it. Config unchanged. Needs owner OK (config file rename) |

## 4. Test gaps (added alongside the fixes)

| ID | Missing or wrong test | Plan reference |
| -- | --------------------- | -------------- |
| T1 | **S12**, two real connections: `SHOW transaction_isolation` is `read committed` (checked through the app's Prisma pool, not on the blocked connection); the logged `DELETE` and `UPDATE` are single statements whose SQL contains both expiry columns (a SQL-shape check, not an exact-predicate check); a concurrently written newer `lastSeenAt` survives | 13.2 S12, 8.2 |
| T2 | S7 fake interleaving models an impossible transition (an absolutely expired row cannot be renewed because `renew` requires `expiresAt > now`). Rewrite as an idle-boundary race with two request timestamps and a still-valid `expiresAt` | 8.2 |
| T3 | S11c (absolute expiry with a recent `lastSeenAt`), second S11d interleaving, S11f, exact 5-minute and 24-hour boundaries | 13.2 |
| T4 | D20 counting: `400`, `413`, `415` and pair-generated `429` count against the IP limiter; a real `5xx` counts for neither login limiter; pair counts `401` only; register counts every attempt. The existing test titled "does not count validation-free 5xx or successes" tests only successes and is renamed | 9.2, 13.2 C |
| T5 | Production cookie: `__Host-formline_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`; production logout clears with matching attributes | 8.3 |
| T6 | Parser inputs: missing `Content-Type`, array body, unknown `Content-Encoding` (415), corrupt gzip (400), `request.size.invalid` (400); pin the status and body for a malformed percent-encoded path and for `/api/%E0%A4%A` (F4a). Behaviour stays as the plan specifies (`text/plain` and missing `Content-Type` are `400 VALIDATION_FAILED`) | 13.2 F4a, F5a |
| T7 | Source checks B4/H1: auth source has no `argon2` import and does not import `isLockedFormatHash`; the only password hashing goes through `password.ts`. After step 4 this is covered by the import-boundary rule where possible | 13.2 H1 |
| T8 | Rename the test that claims "byte-identical" 401s; it compares the body, `Content-Length` and `Content-Type` | 13.2 B2 |
| T9 | Client: login validation visible; registration `name`, `email` and `password` errors visible; failed logout (network and `500`) stays signed in with an error; `initFailed` resets after a later success; startup timeout path; a `name` issue maps to a name message; `403`, `429`, `5xx` do not sign the user out; concurrent `401`s navigate once; the autofill-style case where the DOM value differs from the signal | 13.2 I3 |
| T10 | Rate-limit headers on real responses. Pass criteria: a `429` from the login IP limiter and from the pair limiter each carries exactly one `Retry-After` whose value is a positive integer not larger than the window and equals the remaining seconds (not the full window when the request is made mid-window). The test also records, as an assertion, which `RateLimit` and `RateLimit-Policy` values the response carries after both limiters ran, and the policy in step 3 is chosen to match that observation | 9.2 |
| T11 | `it.each` titles stop printing the submitted passwords | n/a |

## 5. Execution order (each step is a separate change, tests first, owner approves and reviews each)

| Step | Work | Notes |
| ---- | ---- | ----- |
| 0 | This plan, the `AGENTS.md` rule and the approval-wording fix | Done |
| 1 | **Client fixes** F1, F2, F3, F4, F11, F18a, T9 | Lightweight checks for non-empty and email format on login and registration; registration also shows the 15-character helper. Login adds no minimum length (D2). No `@angular/forms` (D14). Registration `name`, `email` and `password` errors all display. Registration also checks password length locally (15 to 128 characters per `SPEC.md` line 280; the server counts code points, `password-policy.ts`); the blocklist stays server-side; login keeps no minimum. The startup `/me` timeout (F4) must end in a recoverable failure state: the app still bootstraps and renders, and recovers when the server becomes available. The test proves bootstrap completes after the timeout, not only that the request times out. Read input values from the DOM at submit time as a defensive change with a regression test; real autofill reproduction stays O2 |
| 2 | **Session evidence** T1 (S12), T2, T3 | Runs before the server fixes because S12 is the only proof of the plan 8.2 argument. S12 uses the direct `pg` dependency already in `server/package.json`; no new dependency. If S12(d) or S12(e) fails, stop and revise plan 8.2 with the owner before more code relies on it |
| 3 | **Server fixes** F5, F6, F7, F8, F9, F10, F12, F13, DV4, T4, T5, T6, T8, T10, T11 | Keep every approved status and contract. Does not touch name or email validation (O3 and O4 stay open and unchanged). F5 changes only the header value. F7 is one transaction (create the new session and delete the old one, both or neither; the cookie is set only after commit), with a test that a failed transaction sends no `Set-Cookie`. F8 fails closed with `500` when the address is missing (R-D11), not another shared fallback. F10 maps Zod issues to Formline-owned codes. F12 fails startup in production when `staticDir/index.html` is missing |
| 4 | **Auth Option B refactor** F14, F15, T7 | **Precondition: steps 2 and 3 are green.** Dependency direction: routes -> auth service -> repository contracts -> Prisma implementations. Routes do not import Prisma; services import neither Express nor Prisma; password policy returns a code and the HTTP mapping to `ApiError` happens in the layer above; typed request context replaces the `res.locals` casts. Transaction ownership is decided before the refactor (O5). Add a small import-boundary lint rule. Behaviour identical; all tests green before and after. No generic repository base, no DI container, no new dependencies |
| 5 | **Config and docs** F16, F17, F19, DV5, DV6, Compose note (R-D7), D12 `Secure`-cookie note | Revert `fonts: false` (done; the client production build passed afterwards). Send `Cache-Control: immutable` only for fingerprinted file names. Rename `client/eslint.config.js` to `.mjs` (owner OK). Update the decision-register rows and every plan paragraph and test row still describing the old D1, D6, D9 and D22 behaviour, the `docker run` line and the Compose cookie note. Record the deviations (section 2) in the PR description. Angular template lint (F18b) only if the owner approves the new devDependency |
| 6 | **Acceptance** | Owner browser walkthrough I2 (manual, required; declining automated Playwright coverage does not remove it) and CSP console check J3; D12 Compose `Secure`-cookie check; Render Blueprint validation; green CI and client `npm audit` on the final head. Slice 5 verification record only with owner approval |

Step 1 status: written and verified by the owner's run in `client/` on 2026-12-21: `npm run typecheck` built, `npm run lint` passed (only the `MODULE_TYPELESS_PACKAGE_JSON` warning, F19, step 5), `npm test` passed (3 files, 55 tests, after the late-401 and email-limit follow-ups), `npm run build` built (main 247.03 kB raw). Not verified: the manual browser walkthrough (I2, step 6). Steps 2 to 5 were later authorized by the owner (see the next status note).

Steps 2 to 5 status (owner message "go finish all nessecary codechanges in one go", 2026-12-21): **written and verified by the owner's runs on 2026-12-21.**

- Server: `npm run typecheck` clean, `npm run lint` clean, `npm test` 20 files passed and 1 skipped (`seed-fresh-db.test.ts`), 234 tests passed and 1 skipped, `npm audit` 0 vulnerabilities.
- S12 (`session-concurrency.test.ts`, 4 tests) passed: isolation premise `read committed`, (a) and (d), (b), (c) and (e). The plan 8.2 argument holds against real PostgreSQL.
- Client: `typecheck`, `lint` (no `MODULE_TYPELESS_PACKAGE_JSON` warning), `npm test` (55 tests) and `npm run build` (main 247.03 kB) passed with `fonts: false` removed and `eslint.config.mjs`.
- Correction found by the run: `body-parser` decodes `br`, so the unsupported-encoding test uses `Content-Encoding: compress` (as plan F5a says).
- Written after those runs and **verified by the owner's run on 2026-12-21 (evening)**: the HTTP-level R-D11 test (`auth-http.test.ts`, a bare Express app around the real auth router and `errorHandler` with `req.ip` hidden, two cases); `replaceForLogin` now deletes the held session before it inserts, so the rollback test in `repositories.test.ts` needs the transaction; the `brotli` helper rename. Server `typecheck` and `lint` clean; `npm test` 20 files passed and 1 skipped, 236 tests passed and 1 skipped. An earlier `npm test` run failed 56 database tests only because the `db` container was not running; after `docker compose up -d db` and `prisma migrate status` ("up to date") all passed. A later run on the same day, after the review follow-ups (the rollback and F9 tests now require a unique violation through the exported `isUniqueViolation`; the R-D11 test also requires the `MissingClientAddressError` log line), gave `typecheck` and `lint` clean and the same 236 passed, 1 skipped. Not shown by either run: that the rollback test fails without the transaction (reasoned from the statement order, not observed).
- Agent-run on 2026-12-21 (evening, head `55c04a9`, owner away and authorized the commands; observed output):
  - Server `npm run build` finished with no output and no error (owner terminal). Client `npm audit`: 0 vulnerabilities.
  - Docker smoke from `M1-verification.md`: image built; container `formline-m1` logged `Formline server listening on 3000`; `/api/health` 200 `{"status":"ok","database":"up"}`; `curl.exe -i http://127.0.0.1:3000/` 200 `text/html` with the app HTML (`requireBuiltClient` path); Docker health `healthy`; `uid=1000(node)`; argon2 check printed `true`. Repeated with `PORT=10000`: listening on 10000, health 200, `healthy`.
  - Over HTTP against the container with `CLIENT_ORIGIN=http://127.0.0.1:3000`: register 201 with `Set-Cookie: __Host-formline_session=...; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax`; `/me` with the cookie 200; a wrong `Origin` 403 `ORIGIN_NOT_ALLOWED`; unknown `/api` path JSON 404; a client route 200 HTML.
  - Browser walkthrough on the Compose stack at `http://localhost:3000` in the Cursor in-app browser (Chromium), driven through CDP: wrong credentials stay on `/login` with "The email or password is incorrect."; **Use Demo Account** fills both fields and stays on `/login`; demo sign-in reaches `/dashboard` and a reload keeps the session (so the `Secure` `__Host-` cookie is accepted on `http://localhost` in this browser); Logout returns to `/login` and `/dashboard` then redirects to `/login`; a fresh signed-out tab on `/register` stays on `/register` and shows "At least 15 characters"; registering a new user ends on `/dashboard` showing that user with no extra `/api/auth/me` request (one `/me` from the initial load before, one after; only `register` was added) and a reload keeps the session; deleting the session row in `psql` and navigating to `/dashboard` lands on `/login` (this exercises revocation of the row; time-based idle and absolute expiry were not exercised in the browser, only by the server tests). This is the agent's CDP run and does **not** replace the owner's manual I2 walkthrough. No CSP violation events were seen on the in-app navigations after the listener was installed.
  - Throwaway users created for these checks (two) were deleted from the dev database; the Compose `app` container was stopped (the `db` container is still up).
- Microsoft Edge walkthrough on 2026-12-21 (agent, Computer Use, owner-authorized; Edge profile signed out; throwaway user `edge.tester1@example.com`, deleted from the dev database afterwards, no orphan sessions): the console was open before reloading `/register` and showed only the expected `401` on `GET /api/auth/me` (no CSP violation, "No issues"); typed by hand, one eye on Password and no native Edge reveal control on either field; mismatch message, clearing after editing the first field, both-field reveal and a real registration to `/dashboard` all behaved as D23 describes; Edge offered to save the password and autofilled `/login`, and the autofilled Sign in worked with no stale error (O2: not reproduced); Logout then Back showed the signed-out `/login` with no dashboard content (`document.title` "Sign in - Formline"). A saved Edge password for `localhost:3000` (throwaway account) may remain in that Edge profile.
- Not verified: the owner's own password manager, the stale "Enter your password." message seen once when the field was filled by the automation tool (not reproduced with real Edge autofill; a tool-input artifact is likely), CI on the head commit (the workflow runs on `pull_request` and pushes to `develop` and `main` only; pull request #4 exists; its first run stopped at the Gitleaks step on a false positive in `password-blocklist.ts` line 92 (`.gitleaksignore` added); the second run passed Gitleaks, typecheck, lint, the seed test, server and client tests, both builds and the Docker build, then failed the server `npm audit` (DV7); the next run, on commit `3687096` with the `mysql2` override and the global Gitleaks fingerprint, passed every step, including the Docker build and both audits: run 50913504792, success), and an actual deploy on Render (the Blueprint is validated, not deployed). Render Blueprint validation: on 2026-12-21 `render blueprints validate render.yaml` (Render CLI v2.45.0, run from a temporary folder, logged in through the owner's browser session, then logged out) returned `valid: true` with a plan of 3 actions (database `formline-db`, service `formline`; no env groups, key-value stores or workflows). Offline, the same file also validated against Render's published JSON Schema (Ajv 2020-12), and a deliberately broken file was rejected. The owner's I2 walkthrough (step 6): the owner delegated the I2 walkthrough to the agent in chat on 2026-12-21. I2 is covered by two agent runs together: the Chromium run above (wrong-password error, **Use Demo Account**, signed-out `/dashboard` redirect, registration with no extra `/api/auth/me`, session persistence after reload, session revocation), made before D23 and the Edge hardening, and the Edge run (D23 behaviour, autofill, Logout then Back, initial-load console).

| Step | Written | Not done |
| ---- | ------- | -------- |
| 2 | `auth/session-concurrency.test.ts` (S12 a to e plus the isolation premise, `testing/query-log.ts`), `auth/session.test.ts` (T2 rewrite, T3 S11 to S11f over real PostgreSQL, exact boundaries) | S12 passed (see above) |
| 3 | F5 to F10, F12, F13, DV4, T4, T5, T6, T8, T10, T11: `auth/rate-limits.ts`, `schemas.ts`, `app.ts` (`authService` test seam, `/api` request id, fingerprinted cache control), `env.ts`, `static-dir.ts`, `auth/auth-http.test.ts` (no database), `auth/repositories.test.ts` | None known |
| 4 | Option B: `auth/auth.service.ts`, `user.repository.ts`, `session.repository.ts`, `request-context.ts`, HTTP-only `routes.ts`; boundary rules in `server/eslint.config.js` | O5 recommendation (atomic repository operation) applied without an owner answer; both reviewers agreed |
| 5 | F16 (`M1-verification.md` docker run), F19 (`client/eslint.config.mjs`), DV5 (`fonts: false` removed), Compose note (`docker-compose.yml`) | DV6 (stale D1, D6, D9, D22 rows and 8.2, 8.3, S2, S11 text in `M1-module-3-plan.md`); the `fonts: false` revert is unconditional now (the client production build passed) |

Terminal commands: see R-D8 (approved: the owner runs every command).

## 6. Owner questions and answers (O2 closed: not reproduced in Edge, see step 6 notes)

| ID | Question |
| -- | -------- |
| O1a | **Delegated to the agent (owner: "do whatever you suggest", 2026-12-21).** Recommendation applied: keep error logs only for this PR (no new code); the request id stays in the 500 handler log; DV3 stays a documented deviation; a safe one-line-per-request access log (method, path without query, status, request id; no cookies, body or credentials) is deferred to Milestone 4 (polish and production deploy), to be reconsidered before public deployment. |
| O1b | **Delegated to the agent (same chat answer).** Recommendation applied: no security-event logging in this PR (no new code); deferred together with O1a to Milestone 4, safe fields only when added (no emails, passwords, cookies or hashes). |
| O2 | Browser autofill and the back-button cache are hypotheses until reproduced in a real browser. Reproduce first, then decide whether any change is needed beyond reading values at submit time. **Result (2026-12-21, Edge):** real autofill, autofilled sign-in, and Logout then Back did not reproduce any stale error or restored dashboard; no change needed |
| O3 | **Delegated to the agent (owner: "I don't care", 2026-12-21).** Checked: `SPEC.md` has no name-length or control-character rule (it only lists `name` on `User`, line 37), so the spec does not decide this. Recommendation applied: no change; behaviour stays as implemented in `server/src/auth/schemas.ts` (`trim`, 1 to 100 UTF-16 units, no control-character rule). |
| O4 | **Delegated to the agent (same chat answer).** Recommendation applied: no change; email normalization stays trim and lowercase, up to 254 characters, as implemented and as `SPEC.md` line 37 says ("stored trimmed and lowercased"). No NFC or provider-specific canonicalization is added. |
| O5 | **Ratified** (owner: "do whatever you suggest", 2026-12-21; both reviewers had agreed). Applied without an earlier owner answer. Auth transaction ownership for step 4: a small transaction port that the service uses, or one atomic repository operation (for example "replace session")? Recommendation: the atomic repository operation for Auth now (for example `replaceSessionForLogin`), a transaction port when Forms needs multi-repository writes. Applied in step 4. |
| O6 | Answered: fail closed with `500` (R-D11) |

## 7. Reviewer claims checked and not adopted

| Claim | Why not |
| ----- | ------- |
| `text/plain` or a missing `Content-Type` should return `415` | Plan 4.3 and test E5 say `400 VALIDATION_FAILED`; `415` is only for unsupported charset or `Content-Encoding` |
| Add `@angular/forms` or Reactive Forms | D14 |
| Stop counting `400` in the per-IP login limiter | R-D5 keeps D20 |
| Add indexes now, change the schema, add `FormVersion` | D17 and the SPEC; any schema change needs a separate migration plan and owner approval |
| Change the error envelope to Problem Details, `422`, or `405` | The nested envelope and `400` are approved contracts |
| Remove or hide `SessionStore` because it "leaks test concerns" | It is the algorithm's port; the tests use it legitimately |
| Redis, global rate limiter, Pino, CodeQL, SBOM, automated Playwright, branded IDs, event bus | Not required for Module 3; backlog. The manual I2 walkthrough is still required (step 6) |
| Cap successful logins | Locked SPEC rule. A per-user session cap is a separate question, not decided and not in this plan |
| Support both `localhost` and `127.0.0.1` | Would change D10 (see R-D7) |

## 8. Review item dispositions

| Item | Disposition |
| ---- | ----------- |
| S-15 (`name` issue code) | Covered by T9 |
| S-17 (login atomicity) | F7 |
| S-19 (stale sessions never purged) | Deferred, plan 8.5 "known limit", Milestone 4 |
| S-20 (CSP without `upgrade-insecure-requests`) | Accepted; `static.test.ts` asserts it is absent; Compose over HTTP depends on it (D12 note in step 5) |
| S-22 (`X-Request-Id` on static files) | DV4 |
| S-25 (top-level `await`) | Resolved: `"type": "module"`, `NodeNext`, the container started in the smoke run |
| S-27 (test clocks) | Partly resolved: `auth.test.ts` uses the real clock; `session.test.ts` passes a fixed `now`. Rule going forward: new session-expiry tests pass `now` explicitly |
| S-28 (open handles) | Resolved: `express-rate-limit/dist/index.cjs:190` calls `this.interval.unref?.()` on its cleanup timer |
| S-30 (B4/H1 source checks) | T7 |
| L-02 (register keeps a held session) | R-D9 |

## 9. Deferred (record only, not Module 3)

- **Before Milestone 2 (Forms):** owner-scoped repository methods (no unscoped `findById` for user-owned data, tests for missing and foreign resources), a transaction convention for multi-write use cases, a field-type registry, optimistic concurrency for form edits, API versioning and pagination, DTO and unknown-key rules.
- **Before public submissions:** idempotency, size and rate controls, embedding policy, CSV formula neutralization (R7), streaming export, rating and number rules (owner decisions).
- **Milestone 4 / production:** migration delivery and deploy workflow (D16), proxy hop verification, session cleanup, access logging, process signal handling, DB pool and statement timeouts, supply-chain hardening, backups, password reset and email verification, demo account permissions, data retention.

## 10. What is not verified

- CI on the current head: `gh run list --branch feat/m1-module-3-auth-shell` returned no runs. Unknown.
- Everything in step 6.
- `formline-smoke` (Docker) may still be running; stopping it needs the owner's OK.
