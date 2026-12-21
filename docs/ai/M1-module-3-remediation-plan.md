# Module 3 remediation plan

**Status:** documentation only. Nothing in this file is implemented. Implementation of each step below needs the owner's go.

**Base:** feature branch `feat/m1-module-3-auth-shell`, branch base `a4ce2a6` (merge-base with `develop`). Module 3 slices 1 to 4 are committed. This plan covers corrective commits on top of them.

**Classification:** non-trivial (touches authentication, sessions, cookies, rate limits, the client auth flow and the module layout).

**Sources.** Findings come from owner-pasted reviews (Claude, ChatGPT) and a code audit. Each one below was checked against the repository, the installed library source or the chat record; evidence is in the "Evidence" column. Items the reviews raised that were wrong are listed in section 7 so they are not re-opened.

## 1. Owner decisions recorded for this remediation (2026-12-21)

| # | Decision |
| - | -------- |
| R-D1 | Auth module layout: **Option B**. Routes (HTTP), service (use cases), repositories (Prisma only), inside `server/src/auth/`. The existing `SessionStore` port stays. Done **after** the correctness fixes, as its own change, with the same tests green. Not option C. |
| R-D2 | Deliver this remediation plan first, then wait for owner approval before any source change. |
| R-D3 | Approval record wording: the owner authorized slices 1 to 4 in chat and told reviewers not to enforce the commit-hash prerequisite; no hash was supplied; slice 4 covers `Dockerfile`, `docker-compose.yml`, `render.yaml` and `env.ts`; D16 and the D20 benchmark stay out. (Applied to `M1-module-3-plan.md`, lines 12 and 938.) |
| R-D4 | `AGENTS.md` gets a narrow architecture rule (applied, "Implementation" section). |
| R-D5 | D20 stays as approved (the per-IP login limiter keeps counting `400`). The lockout risk is reduced by client-side checks, not by changing the server rule. |
| R-D6 | `@angular/forms` stays out (D14). Client validation is plain TypeScript. |
| R-D7 | Compose is documented as reachable at `http://localhost:3000` only; `127.0.0.1:3000` gets `403` by design (D10 unchanged). |

## 2. Deviations from approved text (written record)

| # | Approved text | What was implemented | Resolution |
| - | ------------- | -------------------- | ---------- |
| DV1 | Test S12 "kept as written" (`M1-module-3-plan.md` 13.2, 15.1): two real connections, `SHOW transaction_isolation`, single-statement shape from the query log | Not written. Substituted: concurrent requests plus wrapped-store tests | Write S12 as approved (step 4). The substitute tests stay as extra coverage and are not a replacement. |
| DV2 | Plan section 10: a failed logout keeps the UI signed in and shows a generic error | `AuthService.logout()` clears state in `finally`; the dashboard swallows the error and navigates | Fix the code (step 1). |
| DV3 | D1: request id "included in server log lines" | Logged only in the 500 handler; there is no access log | Decide: error logs only, or one safe log line per request. Open question O1. |
| DV4 | D1: `X-Request-Id` "on API responses" | Set on every response, including static files | Restrict to `/api`, or record it as accepted (step 2). |
| DV5 | Angular production build change was `inlineCritical: false` | `angular.json` also has `"fonts": false` | Revert unless a concrete need appears (step 5). |
| DV6 | Stale decision rows | D1, D6, D9, D22 rows in the decision register still show the old recommendations | Update the rows to match 15.1 (step 6). |

## 3. Confirmed defects (all fixed in steps 1 to 5)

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
| F17 | Static cache policy says "hashed" but checks only `index.html` | `app.ts` `mountStatic`. Latent: today the build output contains only `index.html`, `main-*.js`, `styles-*.css` |
| F18 | Template and accessibility gaps (page titles, `aria-invalid`, `aria-describedby`, focus) and no Angular template lint | `client/eslint.config.js` has only the `typescript-eslint` presets |

## 4. Test gaps (added alongside the fixes)

| ID | Missing or wrong test | Plan reference |
| -- | --------------------- | -------------- |
| T1 | **S12**, two real connections: `SHOW transaction_isolation` is `read committed`; the logged `DELETE` and `UPDATE` are single statements carrying the full predicates; a concurrently written newer `lastSeenAt` survives | 13.2 S12, 8.2 |
| T2 | S7 fake interleaving models an impossible transition (an absolutely expired row cannot be renewed because `renew` requires `expiresAt > now`). Rewrite as an idle-boundary race with two request timestamps and a still-valid `expiresAt` | 8.2 |
| T3 | S11c (absolute expiry with a recent `lastSeenAt`), second S11d interleaving, S11f, exact 5-minute and 24-hour boundaries | 13.2 |
| T4 | D20 counting: `400`, `413`, `415` and pair-generated `429` count against the IP limiter; a real `5xx` counts for neither login limiter; pair counts `401` only; register counts every attempt. The existing test titled "does not count validation-free 5xx or successes" tests only successes and is renamed | 9.2, 13.2 C |
| T5 | Production cookie: `__Host-formline_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`; production logout clears with matching attributes | 8.3 |
| T6 | Parser inputs: missing `Content-Type`, array body, unknown `Content-Encoding` (415), corrupt gzip (400), `request.size.invalid` (400); pin the status and body for a malformed percent-encoded path and for `/api/%E0%A4%A` (F4a) | 13.2 F4a, F5a |
| T7 | Source checks B4/H1: auth source has no `argon2` import and does not import `isLockedFormatHash`; the only password hashing goes through `password.ts` | 13.2 H1 |
| T8 | Rename the test that claims "byte-identical" 401s; it compares the body, `Content-Length` and `Content-Type` | 13.2 B2 |
| T9 | Client: login validation visible; failed logout (network and `500`) stays signed in with an error; `initFailed` resets after a later success; startup timeout path; `name` issue maps to a name message; `403`, `429`, `5xx` do not sign the user out; concurrent `401`s navigate once | 13.2 I3 |
| T10 | Rate-limit response headers, checked on a real response before choosing a header policy (the pair limiter's `RateLimit` header may replace the IP limiter's) | 9.2 |
| T11 | `it.each` titles stop printing the submitted passwords | n/a |

## 5. Execution order (each step is a separate change, tests first, owner reviews each)

| Step | Work | Notes |
| ---- | ---- | ----- |
| 0 | This plan, the `AGENTS.md` rule and the approval-wording fix | Done in this change |
| 1 | **Client fixes** F1, F2, F3, F4, F11, F18 (titles, `aria-*`, focus), T9 | Lightweight checks for non-empty and email format on login; registration also shows the 15-character helper. Login adds no minimum length (D2). No `@angular/forms`. Read input values from the DOM at submit time (autofill, see O2) |
| 2 | **Server fixes** F5, F6, F7, F8, F9, F10, F12, F13, DV4, T4, T5, T6, T8, T10, T11 | Keep every approved status and contract. Replacing the `Retry-After` override changes only the header value. F7 uses one transaction (create the new session, then delete the old one, both or neither). F10 maps Zod issues to Formline-owned codes. F12 fails startup in production when `staticDir/index.html` is missing |
| 3 | **Session evidence** T1 (S12), T2, T3, T7 | S12 uses the direct `pg` dependency already in `server/package.json`; no new dependency |
| 4 | **Auth Option B refactor** F14, F15 | Routes only parse HTTP and map results; `auth.service.ts` holds register, login, logout and me; `user.repository.ts` and `session.repository.ts` hold Prisma; `session.ts` keeps the algorithm and the `SessionStore` port; password policy returns a code, the HTTP error mapping moves up a layer; typed request context. Add a small import-boundary lint rule: routes do not import Prisma, rules do not import Express or `ApiError`. Behaviour identical; all tests green before and after. No generic repository base, no DI container, no new dependencies |
| 5 | **Config and docs** F16, F17, DV5, DV6, Compose note (R-D7), D12 `Secure`-cookie note | Revert `fonts: false`. Cache `Cache-Control: immutable` only for fingerprinted file names. Update the decision-register rows, the `docker run` line and the Compose cookie note. Record the deviations (section 2) in the PR description |
| 6 | **Acceptance** | Owner browser walkthrough (I2) and CSP console check (J3); D12 Compose `Secure`-cookie check; Render Blueprint validation; green CI and client `npm audit` on the final head. Slice 5 verification record only with owner approval |

Allowed verification commands for each step (no owner prompt needed): `typecheck`, `lint`, `test`, `build`, `npm audit` and read-only git. Commands that start or leave containers running, and any git write, need an explicit owner OK (git writes stay banned).

## 6. Open questions for the owner (not decided; do not assume)

| ID | Question |
| -- | -------- |
| O1 | Request id in logs: error logs only (today), or one safe line per request (method, path, status, request id; no query, cookies, body or credentials)? |
| O2 | Browser autofill and the back-button cache are hypotheses until reproduced in a real browser. Reproduce first, then decide whether any change is needed beyond reading values at submit time |
| O3 | Name length: 100 UTF-16 units (today) or 100 code points? Should control characters be rejected? (Spec text decides; not assumed.) |
| O4 | Email canonicalization beyond lowercase (NFC, other)? Not changed unless decided |

## 7. Reviewer claims checked and not adopted

| Claim | Why not |
| ----- | ------- |
| `text/plain` or a missing `Content-Type` should return `415` | Plan 4.3 and test E5 say `400 VALIDATION_FAILED`; `415` is only for unsupported charset or `Content-Encoding` |
| Add `@angular/forms` or Reactive Forms | D14 |
| Stop counting `400` in the per-IP login limiter | R-D5 keeps D20 |
| Add indexes now, change the schema, add `FormVersion` | D17 and the SPEC; any schema change needs a separate migration plan and owner approval |
| Change the error envelope to Problem Details, `422`, or `405` | The nested envelope and `400` are approved contracts |
| Remove or hide `SessionStore` because it "leaks test concerns" | It is the algorithm's port; the tests use it legitimately |
| Redis, global rate limiter, Pino, CodeQL, SBOM, Playwright, branded IDs, event bus | Not required for Module 3; backlog |
| Cap successful logins | Locked SPEC rule |
| Support both `localhost` and `127.0.0.1` | Would change D10 |

## 8. Deferred (record only, not Module 3)

- **Before Milestone 2 (Forms):** owner-scoped repository methods (no unscoped `findById` for user-owned data, tests for missing and foreign resources), a transaction convention for multi-write use cases, a field-type registry, optimistic concurrency for form edits, API versioning and pagination, DTO and unknown-key rules.
- **Before public submissions:** idempotency, size and rate controls, embedding policy, CSV formula neutralization (R7), streaming export, rating and number rules (owner decisions).
- **Milestone 4 / production:** migration delivery and deploy workflow (D16), proxy hop verification, session cleanup, access logging, process signal handling, DB pool and statement timeouts, supply-chain hardening, backups, password reset and email verification, demo account permissions, data retention.

## 9. What is not verified

- CI on the current head: `gh run list --branch feat/m1-module-3-auth-shell` returned no runs. Unknown.
- Everything in step 6.
- `formline-smoke` (Docker) may still be running; stopping it needs the owner's OK.
