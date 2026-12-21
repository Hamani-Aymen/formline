# Milestone 1, Module 3 plan: Authentication and Authenticated Application Shell

Status: **PLAN ONLY (revision 1, unreviewed).** No `src/` code, test, schema, migration, workflow, Dockerfile, dependency, `SPEC.md` or `M1-verification.md` change is authorized by this document. Implementation needs a separate owner approval that names this revision and its commit hash, and that names every workflow or Dockerfile change it covers.

Branch: `feat/m1-module-3-auth-shell`, created by the owner from `develop` at `a4ce2a6` (the checkout was on `develop` when this plan was first written) and pushed with upstream tracking. Implementation must never happen on `develop` (see `.cursor/rules/branch-workflow.mdc`).

**Gates still open:**

1. Owner review and approval of this plan, including the decisions in section 15.
2. The implementation approval that names the approved revision and commit hash.
3. Separate approval for any change to `.github/workflows/ci.yml`, `Dockerfile`, `docker-compose.yml`, `render.yaml`, `client/package.json` (new dependency) or `angular.json`.

## 1. Purpose, classification and scope

**Classification: non-trivial.** It adds endpoints, a cross-cutting error contract, cookie and session handling, security headers, a client router and a Docker client build.

**Purpose.** Deliver `SPEC.md` Module 3 (line 130 onward): `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`; password policy; server-side sessions; cookie, Origin, `X-Formline-Request` and rate-limit protections; Login and Register pages; **Use Demo Account** prefill; protected `/dashboard` shell with Logout; Angular production build in the image; production CSP.

**In scope**

- One API error envelope, applied to every non-2xx JSON response the server produces (decided before any auth route).
- Auth routes, session store logic, `requireAuth` middleware, rate limiters, Origin and header guard, auth body limit.
- Login behavior for valid legacy hashes and for hashes that make `argon2.verify` throw.
- Local cookie-auth development path (Angular dev server to API).
- Angular router, auth state, interceptor, Login, Register, Dashboard shell.
- Docker client build, Express static serving with SPA fallback, production CSP.
- A written production migration delivery decision (not an implementation).
- Tests and verification rows for the above.

**Out of scope**

- Forms CRUD, public forms, submissions, CSV (Milestones 2 and 3).
- Password change, account disable, email change, account deletion, logout-all, email verification, password reset.
- Production deploy, live `X-Forwarded-For` check, seed on deploy (Milestone 4).
- Any schema change or migration (section 8.5 argues none is needed).
- Editing `SPEC.md`, Module 1 or Module 2 documents, or `M1-verification.md` (proposed row additions are listed in 13.3 and wait for owner approval).
- Reopening settled Module 1 and Module 2 decisions (seed lock order, D1 to D11, helper design D4).

## 2. Verified repository baseline

Every row cites a file and line from the checkout read on 2026-12-21. Nothing here comes from memory.

### 2.1 Repository state

| Fact | Source |
| --- | --- |
| Checked-out branch is `develop` | `.git/HEAD`: `ref: refs/heads/develop` |
| Local `develop` and `origin/develop` both point at `a4ce2a6fd6cab041259ebc112efc20ca6e74f47a` (the expected Module 2 squash commit `a4ce2a6`) | `.git/refs/heads/develop`, `.git/refs/remotes/origin/develop` |
| `docs/ai/` holds `DOCS-FIRST-WORKFLOW.md`, `M1-module-2-plan.md`, `M1-verification.md`. There is **no** `M1-module-1-plan.md` | directory listing |

### 2.2 Password helper (Module 2, imported by Module 3, never copied)

| Fact | Source |
| --- | --- |
| `hashPassword` = `argon2.hash(plain.normalize("NFC"), HASH_OPTIONS)`; options `argon2id`, `memoryCost 19456`, `timeCost 2`, `parallelism 1`, `hashLength 32` | `server/src/password.ts:6-11`, `:21-23` |
| `verifyPassword(hash, plain)` = `argon2.verify(hash, plain.normalize("NFC"))`. Strict: argon2 errors propagate | `server/src/password.ts:30-32` and its doc comment (`:24-29`) |
| `isLockedFormatHash` is a pure regex check, never calls argon2, never throws. Its comment says "This is the demo-seed policy, not an acceptance rule for every real account" | `server/src/password.ts:18-19`, `:34-40` |
| `argon2.verify` returns `true` for a valid hash of the right password with other parameters (`m=4096`) or other variants (`argon2i`, `argon2d`) | `docs/ai/M1-module-2-plan.md` section 3 table (lines 33-34), observed experiment |
| `argon2.verify` on malformed hashes returns `false` or throws; thrown types and messages vary (`TypeError` with several messages, plain `Error`) | `docs/ai/M1-module-2-plan.md` lines 79-107 |
| `argon2.needsRehash` is exported; it returned `false` for `argon2i`/`argon2d` hashes made with the locked memory, time and parallelism values, so it does not flag a wrong variant on those inputs | `server/node_modules/argon2/argon2.d.cts:5,42`; `M1-module-2-plan.md` line 35 |

### 2.3 Server (Express app, env, errors)

| Fact | Source |
| --- | --- |
| `createApp(prisma, env, options)` mounts: `trust proxy` from `TRUST_PROXY_HOPS`, `helmet({ contentSecurityPolicy: false })`, `cors({ origin: env.CLIENT_ORIGIN, credentials: true })` only when `NODE_ENV !== "production"`, `cookieParser()`, `GET /api/health`, a JSON 404, `errorHandler`. No body parser, no static serving, no auth routes | `server/src/app.ts:36-69` (`:36` trust proxy, `:37-41` helmet with CSP off, `:44-52` CORS, `:52` cookie parser, `:64-66` 404) |
| Current error bodies are `{ "error": "<CODE>" }` with codes `BAD_REQUEST`, `PAYLOAD_TOO_LARGE`, `REQUEST_ERROR`, `INTERNAL_ERROR`, `NOT_FOUND`. They are placeholders by their own comment | `server/src/error-handler.ts:3-8`, `:31-34`, `:40`; `server/src/app.ts:64-66` |
| `errorHandler` maps any thrown `status`/`statusCode` in 400..499 to a client error and logs only method, path and error class for the rest | `server/src/error-handler.ts:10-41` |
| Existing tests assert those exact placeholder bodies (404 `{error:"NOT_FOUND"}`, 400 `{error:"BAD_REQUEST"}`, 413 `{error:"PAYLOAD_TOO_LARGE"}`, 500 `{error:"INTERNAL_ERROR"}`) | `server/src/app.test.ts:92`, `:154`, `:163`, `:175` |
| `GET /api/health` returns `{status, database}` (200 or 503), not an error envelope | `server/src/app.ts:54-62` (route starts at `:54`) |
| Env: `CLIENT_ORIGIN` default `http://localhost:4200`; `TRUST_PROXY_HOPS` default `1` in production, `false` otherwise; `NODE_ENV` in `development`/`test`/`production` | `server/src/env.ts:12-21` |
| Dependencies already declared, exact pins: `cookie-parser 1.4.7`, `cors 2.8.6`, `express 5.3.0`, `express-rate-limit 8.7.6`, `helmet 9.0.0`, `zod 4.6.7`, `argon2 0.45.3` | `server/package.json:22-31` |
| `express-rate-limit@8.7.6` exposes `skipSuccessfulRequests` ("skip all requests that have a status code less than 400"), `requestWasSuccessful`, `keyGenerator`, `handler`, `retryAfter`, `passOnStoreError`, `validate` | `server/node_modules/express-rate-limit/dist/index.d.ts` (lines around 395-500) |
| Vitest runs files sequentially (`fileParallelism: false`); `readTestEnv()` forces `NODE_ENV: "test"` and requires the guarded `formline_test` URL | `server/vitest.config.ts:5-6`; `server/src/testing/test-database.ts:44-51` |
| `runSeed(prisma, options)` returns an object containing `passwordReplaced: boolean` | `server/src/seed/run-seed.ts:23`, `:56` |

### 2.4 Schema (no change proposed)

| Fact | Source |
| --- | --- |
| `User`: `id` (uuid v7 default), `email` `@unique`, `name` (required), `passwordHash`, `createdAt`. Email normalization is application-level (the column is plain text) | `server/prisma/schema.prisma:29-37`; `SPEC.md` section 4 |
| `Session`: `id` (uuid v7 default), `userId` (FK, cascade), `tokenHash` `@unique`, `createdAt` (default), `lastSeenAt` and `expiresAt` **with no default** (the route must supply both), relation to `User` | `server/prisma/schema.prisma:39-47` |
| The only indexes are primary keys and the unique constraints. No `Session(userId)` index | `server/prisma/migrations/20261219120000_init/migration.sql` (Module 1; see also `M1-verification.md` carry-forward) |

### 2.5 Client

| Fact | Source |
| --- | --- |
| Dependencies: `@angular/common`, `compiler`, `core`, `platform-browser` at `22.3.4`, `rxjs 7.8.2`, `tslib 2.9.1`. **No `@angular/router`, no `@angular/forms`.** No test runner (`npm test` is an echo) | `client/package.json:11-20`, `:9` |
| `appConfig` provides only `provideBrowserGlobalErrorListeners()`. No router, no HttpClient. The one template is a placeholder: "Platform scaffold. Authentication lands in a later module." | `client/src/app/app.config.ts`, `client/src/app/app.html` |
| `angular.json`: builder `@angular/build:application`, `outputPath` `dist/formline`, `serve` has no `proxyConfig`, no `security`/`autoCsp` option set | `client/angular.json:11-44` |
| `@angular/build` schema has `autoCsp` (default `false`, described as experimental/preview) and `optimization.styles.inlineCritical` (default `true`) | `client/node_modules/@angular/build/src/builders/application/schema.json:63-65`, `:243-246` |

### 2.6 Docker, Compose, CI, Render

| Fact | Source |
| --- | --- |
| Image is server-only: build stage `npm ci`, `prisma generate`, `npm run build`, `npm prune --omit=dev`. No client stage. Runtime copies `node_modules`, `dist`, `prisma/`, `prisma7.config.ts`; `USER node`; `CMD node dist/src/index.js`. No migrate step | `Dockerfile:3-16`, `:25-43` |
| Dockerfile comment: Prisma CLI is in the image only through an optional peer dependency; `prisma migrate status` was observed failing there (no OpenSSL, non-root cannot write engine files) | `Dockerfile:28-32`; `SPEC.md` section 2 |
| Compose runs the app as `NODE_ENV=production` on `127.0.0.1:3000`, `CLIENT_ORIGIN=http://localhost:4200`, `TRUST_PROXY_HOPS=false` | `docker-compose.yml` `app.environment`, `ports` |
| CI job `verify`: `prisma migrate deploy` against the service database (`ci.yml:77`), seed fresh-database step, `Test server`, `Build client`, `Build Docker image` (`ci.yml:129-142`). CI never runs the image and never runs a client test | `.github/workflows/ci.yml` |
| `render.yaml`: free web service and free database, `healthCheckPath: /api/health`, env `NODE_ENV`, `TRUST_PROXY_HOPS`, `DATABASE_URL`. No `CLIENT_ORIGIN`, no pre-deploy or release command | `render.yaml:4,10,13,17` |

### 2.7 Not yet verified

| Claim | Command or evidence that would prove it |
| --- | --- |
| Working tree is clean and `HEAD` is exactly `a4ce2a6` (only the refs files were read; no `git status` was run) | Owner: `git status --short; git log --oneline -3` |
| Express 5.3.0 forwards a rejected promise from an `async` handler to the error handler (documented Express 5 behavior, not observed here) | Slice 1 test: an `async` route that throws returns the 500 envelope |
| Prisma 7.10.1 with `adapter-pg` surfaces a duplicate-email insert as `PrismaClientKnownRequestError` code `P2002` (`M1-verification.md` carry-forward says to check) | Slice 2 test against `formline_test` |
| Express 5.3.0 `res.clearCookie` output for `__Host-` cookies (flags and `Max-Age`/`Expires`) | Slice 2 test asserting the exact `Set-Cookie` header |
| Whether Chrome, Edge and Firefox store and send a `Secure` cookie on plain `http://localhost` (matters for the production-like Compose stack) | Owner manual browser check, section 8.4 |
| Whether the Angular dev server proxy forwards the browser `Origin` header unchanged | Owner manual browser check, section 7.2 |
| Output directory of `ng build` (`dist/formline/browser`?) | Owner: `cd client; npm run build; Get-ChildItem dist\formline` |
| Which inline scripts or styles the built `index.html` contains, and whether Angular's runtime `<style>` injection needs `style-src 'unsafe-inline'` | Owner: inspect `client/dist/formline/browser/index.html` after `npm run build`; browser console on the built app |
| `@angular/common/http` provides `HttpClient` and `withInterceptors` in `22.3.4` | Slice 4 typecheck |
| Render free-plan support for a pre-deploy command, Render database backup availability on the free plan, `prisma migrate deploy` advisory-lock and failed-migration behavior in 7.10.1 | Render and Prisma documentation, checked by the owner before the Milestone 4 decision |
| Argon2 worker concurrency under many simultaneous successful logins (memory and latency on a small instance) | Measured in Milestone 4 on the deploy host (`SPEC.md` line 289 already says "benchmark on the deploy host") |

## 3. Contradictions, gaps and questions found while reading

These are surfaced, not decided.

1. **`SPEC.md` does not say what "matching `Origin`" means in production.** The only configured origin is `CLIENT_ORIGIN`, which defaults to the Angular dev origin and is unset in `render.yaml` and Compose. See D10.
2. **Register fields are not specified.** `User.name` is required (`schema.prisma:32`), but `SPEC.md` Module 3 never says whether Register collects a name. See D5.
3. **Cookie expiry is not specified** (session cookie versus persistent). See D9.
4. **Logout on a signed-out request is not specified.** Section 9 says only "Logout deletes that session and clears the cookie". See D8.
5. **No common-password blocklist exists in the repo** and the spec does not name a source, size or case rule. See D6.
6. **The production-like Compose stack serves HTTP** while production cookies are `Secure` with the `__Host-` prefix. Browser behavior is unverified. See D12.
7. **The image has no client and Express serves no static files**, although `SPEC.md` section 2 says Express serves the Angular build and Module 3 owns the image change. This is expected scope, not a defect.
8. **`@angular/router` is not a dependency.** `/login`, `/register`, `/dashboard`, guards and the "login 401 does not redirect" rule need it. A new dependency needs an owner decision (`AGENTS.md`, "No new dependency without my decision"). See D14.
9. **The existing tests pin the placeholder error bodies.** Adopting an envelope changes four assertions in `server/src/app.test.ts`. Expected, but it is a visible diff.
10. **`SPEC.md` "Successful logins do not count" against the rate limit** means a client that knows a valid password (the demo password is public) can start unlimited concurrent Argon2 verifications. See D20.

## 4. API error envelope (decide before any auth route)

### 4.1 Existing convention (2.3)

`{ "error": "<CODE>" }` with a string. Four placeholders, no message, no details, no field errors. `GET /api/health` has its own probe shape.

### 4.2 Options

| Option | Shape | Pros | Cons |
| --- | --- | --- | --- |
| A. Keep flat string, add optional sibling fields | `{ "error": "CODE", "message"?, "details"? }` | Smallest diff, existing tests keep passing | `error` stays a bare string; validation details sit beside it; shape drifts as fields are added |
| **B. Nested object (recommended)** | `{ "error": { "code", "message", "details"? } }` | One place for everything; `error` is always an object, so clients branch on `error.code`; extensible without touching the top level | Changes the four existing placeholder assertions |
| C. RFC 9457 `application/problem+json` | `{ type, title, status, detail, ... }` | Standard | `type` URIs and a new media type add ceremony for a one-origin app; Angular and tests gain little |

### 4.3 Recommendation (not an approved decision, D1)

Option B.

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "The request is invalid.", "details": { "fields": [ { "path": "password", "code": "PASSWORD_TOO_SHORT" } ] } } }
```

Rules:

- `code` is a stable upper-snake-case string. Clients branch only on `code`. `message` is a fixed, safe English string per code, never built from input, exception text or SQL.
- `details` exists only for `VALIDATION_FAILED`. It lists `{ path, code }` pairs. It never echoes the submitted value (so a rejected password is never reflected).
- **No request id** in this module. One container, one log stream, logs carry method, path and error class. Adding `X-Request-Id` plus a body field is a cheap later change; it is not justified by anything in Module 3 (D1 asks the owner).
- Internal logging stays as in `error-handler.ts:36-39`: method, path (no query), error class. Never message, headers, cookies, body, hash or token.
- A single `ApiError` class (code, status, optional details) and one `sendError` path produce every error body: thrown errors, the 404 fallback, the Origin guard, the rate-limit handler, and Zod failures. Body-parser errors (`status` 400/413) keep their mapping.
- `GET /api/health` is unchanged (infrastructure probe, not part of the envelope). Stated here so a reviewer does not read it as an omission.

### 4.4 Code and status table

This table is the Module 3 contract. Statuses are from `SPEC.md` "Module 3 failure statuses" (line 335 onward). Codes are the recommendation.

| Situation | Status | `error.code` |
| --- | --- | --- |
| Protected route without a valid session (missing, invalid, expired, idle) | 401 | `UNAUTHENTICATED` |
| Login: unknown email, wrong password, unverifiable stored hash, `verify` throwing | 401 | `INVALID_CREDENTIALS` (identical for all four) |
| Missing, `null` or foreign `Origin` on a state-changing request | 403 | `ORIGIN_NOT_ALLOWED` |
| Missing `X-Formline-Request: 1` on a state-changing API request | 403 | `CLIENT_HEADER_REQUIRED` |
| Owner delete/unpublish of a canonical form (Milestone 2) | 403 | `CANONICAL_FORM_PROTECTED` (name fixed by `SPEC.md`) |
| Auth JSON body over 100kb | 413 | `PAYLOAD_TOO_LARGE` |
| Malformed JSON | 400 | `BAD_REQUEST` |
| Zod failure, password length, blocklist | 400 | `VALIDATION_FAILED` with `details.fields` |
| Login or register rate limit (IP or pair) | 429 | `RATE_LIMITED` (+ `Retry-After`) |
| Register with an existing normalized email | 409 | `EMAIL_ALREADY_REGISTERED` |
| Unknown `/api/*` route, or missing/not-owned owner-scoped resource | 404 | `NOT_FOUND` (same body for both, as `SPEC.md` requires) |
| Anything unhandled, including database failures | 500 | `INTERNAL_ERROR` |

Database unavailable on login or register returns `500 INTERNAL_ERROR` in this module. Mapping connectivity failures to `503` is possible but nothing in `SPEC.md` asks for it, and health already reports database state separately. It is **not** turned into `401` (section 6).

`CLIENT_HEADER_REQUIRED` and `ORIGIN_NOT_ALLOWED` are distinct so tests can tell which guard fired. Both are `403`, as `SPEC.md` requires. A single shared code is an acceptable simplification if the owner prefers it.

### 4.5 Client side

The Angular client reads only `error.code` (and `details.fields[].path/code` for field hints). A non-JSON or non-envelope error response (for example an infrastructure `502` HTML page) is treated as an unknown failure with a generic message. The client never displays `message` from an unknown shape.

### 4.6 Security properties to test (section 13)

No stack, SQL text, hash (`$argon2`), token, cookie or submitted password appears in any error body or in any log line captured during the test run.

## 5. Registration and login flows

### 5.1 Request pipeline (order matters)

For every state-changing `/api/*` request (POST, PUT, PATCH, DELETE):

1. `cors` (non-production only; answers preflight; existing).
2. Origin guard: `Origin` must exactly equal the allowed origin (D10); missing, `null` or different returns `403 ORIGIN_NOT_ALLOWED`.
3. Header guard: `X-Formline-Request` must be `1`; otherwise `403 CLIENT_HEADER_REQUIRED`.
4. For `/api/auth/login` and `/api/auth/register`: IP rate limiter, then `express.json({ limit: "100kb" })` (auth routes only, `SPEC.md` line 329), then Zod, then (login only) the `(IP, normalized email)` limiter, then the handler.
5. `cookieParser` already runs before routes; `requireAuth` applies to protected routes only.

`GET`, `HEAD` and `OPTIONS` skip steps 2 and 3 (`SPEC.md` line 320: "No state change on GET"). Nothing in Module 3 changes state on GET.

Order consequences, stated so they are tested: a request with a bad Origin never reaches a rate limiter or the parser; an oversized body returns 413 only after Origin and header pass; the IP limiter sees 400, 401 and 413 responses as failures (default status >= 400, `express-rate-limit` option `skipSuccessfulRequests`).

### 5.2 Registration

1. Zod: `email` string, trimmed and lowercased (`trim().toLowerCase()`, per `SPEC.md` section 4), valid email format, maximum 254 characters; password string; plus the register fields chosen in D5.
2. Password rules, in this order, all `400 VALIDATION_FAILED` with a field code: NFC-normalize, count Unicode code points; fewer than 15 returns `PASSWORD_TOO_SHORT`; more than 128 returns `PASSWORD_TOO_LONG`; blocklist match returns `PASSWORD_COMMON` (also for `FormlineDemo2026!`). No composition rules. The length checks run before hashing so oversized input is never hashed.
3. `hashPassword` (imported from `server/src/password.ts`). Hashing runs **outside** any database transaction.
4. `prisma.user.create` (id from the schema default). Duplicate email is decided by the unique constraint, not by a prior read, so two concurrent registrations cannot both succeed; a `P2002` on `email` returns `409 EMAIL_ALREADY_REGISTERED`. Any other database error is `500`.
5. Create a session (section 8) and set the cookie; respond `201` with `{ "user": { "id", "email", "name" } }`.
6. Whether the reserved demo email returns `409` even when no demo row exists is D7.

Register `409` discloses that an email is registered. This is the documented, accepted behavior in `SPEC.md` ("That discloses whether an email is registered").

### 5.3 Login

1. Zod: `email` trimmed and lowercased, valid format, maximum 254; `password` a string, non-empty, at most 128 code points after NFC. **Login does not enforce the 15-character minimum** (a minimum on login would only be a policy check; the stored password already passed it at registration, and a later minimum change must not lock anyone out). Violations return `400 VALIDATION_FAILED`, independent of whether the account exists, so they leak nothing.
2. `findUnique({ where: { email } })`. A database error here propagates to `500`.
3. Choose the hash to verify: the user's `passwordHash`, or, if there is no such user, a process-wide dummy hash (5.4).
4. Verify in its **own** `try/catch` around `verifyPassword` only (section 6). `ok = user !== null && result === true`.
5. If not `ok`: `401 INVALID_CREDENTIALS`, same body and headers for every failing path.
6. If `ok`: create a **new** session token (never reuse an incoming cookie), set the cookie, respond `200` with `{ "user": { "id", "email", "name" } }`. Responses never include `passwordHash`.
7. If the request carried a session cookie, the handler deletes the session it names (best effort, by token hash) before issuing the new one. This avoids leaving an orphaned session when a signed-in browser logs in again. It is a small recommendation (D4 note), not a `SPEC.md` requirement.

Argon2 work is only ever done by the shared helper. The route imports `verifyPassword`, `hashPassword` and nothing from `argon2` directly (verification row "Auth uses shared helper", enforced by a test that greps the new auth source for `from "argon2"`).

### 5.4 Dummy hash for unknown emails

`SPEC.md` line 289: "If the email is unknown at login, still run a dummy Argon2 verify".

Recommendation: build the dummy lazily, once per process, with `hashPassword(<random UUID>)` and memoize the promise. This guarantees the dummy has the current locked parameters, so the unknown-email path costs the same as a normal verify, and it needs no hash literal in source. A hard-coded literal is the alternative; it works too but must be regenerated when the parameters change.

### 5.5 Timing

- Unknown email, wrong password and `false` all run one Argon2 verify at the same parameters: equal work.
- A **throwing** verify (corrupt stored hash) returns almost immediately. That is the only account state with a visibly different response time. Recommendation (D4): after a throw, run one dummy verify (itself wrapped, result ignored) before responding, so a corrupt-hash account is not distinguishable by time. The cost is a few lines and one test. If the owner prefers less code, skipping it leaks only "this account has a corrupt hash", which cannot occur through the application's own register path.
- Requests that fail validation (`400`) are fast by design and independent of account existence.
- No further timing normalization (random jitter, constant-time sleeps) is proposed. The rate limiters already bound online probing, and the remaining difference (database read time) is not account-dependent in a way the plan can justify defending.

## 6. Legacy password compatibility and upgrade policy

### 6.1 What is actually true today

Only `hashPassword` ever writes a `passwordHash` (seed and, in Module 3, register). Both use the locked parameters (`m=19456,t=2,p=1`, `argon2id`, `v=19`). **There are no pre-existing legacy hashes in this repository's database**, so a "legacy valid hash" can only come from a future parameter change, a manual data edit, or an import. The policy below protects that future, and the tests simulate it with hashes generated in the test.

### 6.2 Hard rule (from `M1-verification.md` carry-forward and `password.ts:34-40`)

**Login must not call `isLockedFormatHash` as a gate.** `isLockedFormatHash` is demo-seed storage policy. A real account whose stored hash is a valid Argon2 encoding with other parameters or another variant must reach `verifyPassword`.

### 6.3 Handling by stored-hash class

| Stored hash class | `verifyPassword` outcome | Login result |
| --- | --- | --- |
| Locked-format Argon2id, correct password | `true` | success |
| Locked-format Argon2id, wrong password | `false` | `401 INVALID_CREDENTIALS` |
| Valid legacy hash (other `m`/`t`/`p`, or `argon2i`/`argon2d`), correct password | `true` (observed, 2.2) | success (policy D3) |
| Valid legacy hash, wrong password | `false` | `401` |
| Malformed or unsupported encoding, one of the observed shapes | `false` or **throws** `TypeError`/`Error` (types and messages vary) | `401 INVALID_CREDENTIALS` |
| Unexpected throw on a well-formed hash (native failure) | throws | `401` and a redacted log line; see below |

The thrown message is never logged, never returned, and no test pins any of the argon2 messages (they come from the native binding and can change on upgrade; `M1-module-2-plan.md` line 107).

### 6.4 Separating verification failures from infrastructure failures

Only the `verifyPassword(...)` call is inside the `try/catch` that converts a throw to "not ok". The user lookup, session insert, any rehash update and everything else stay outside it, so:

- Database down during `findUnique`: `500 INTERNAL_ERROR`, never `401`.
- `verify` returns `false` or throws: `401`.
- Session insert fails after a correct password: `500`.

One acknowledged ambiguity: a `throw` from `verify` on a well-formed hash could in principle be a native or resource failure (for example out of memory), not a credential failure. Converting it to `401` is the `M1-verification.md` carry-forward contract ("any throw ... yields the generic `401`, never a `500`"). The redacted log line (`Login verification failed: <ErrorClass>`, no hash, no password, no message) is what lets the owner notice a systemic problem. This plan does not invent a second category.

### 6.5 Upgrade (rehash) options

| Option | Behavior | Pros | Cons |
| --- | --- | --- | --- |
| **1. Accept legacy, no rehash (recommended now, D3)** | Verify whatever verifies; keep the stored hash | Smallest design; nothing to race; no legacy population exists to upgrade | Weak legacy parameters would persist until a later module adds rehash |
| 2. Accept and rehash on success | After a successful verify of a non-locked-format hash, compute `hashPassword(plain)` and conditionally replace the stored hash | Converges the database on the locked format | Extra login latency; new write path on the login route; needs the concurrency rules below; trigger detection is imperfect (`needsRehash` misses wrong variants on locked inputs, 2.2) |
| 3. Reject non-locked hashes | Treat non-locked as `401` | Strict | Locks out any user whose valid hash predates a parameter change; contradicts the carry-forward warning |

Recommendation: option 1 in Module 3, and record that rehash belongs with the first change of the locked parameters (it can be added without touching the schema).

If the owner chooses option 2, the minimum safe design is:

- Trigger: `verifyPassword` returned `true` **and** `isLockedFormatHash(stored)` is `false`. This uses the structural check only after verification, never as a gate. (`needsRehash` is not used, because it was observed not to detect the variant.)
- Hash after verification and **outside** any transaction (`hashPassword(plain)`).
- Compare-and-set: `updateMany({ where: { id, passwordHash: <old> }, data: { passwordHash: <new> } })`. A `count` of `0` means another request or a reseed changed the hash first; ignore it, do not retry, and do not fail the login.
- A rehash failure (database error) is logged by class only and must not fail an otherwise successful login.
- **No session consequence.** A rehash is not a password change: it deletes no sessions, and the session created for this login is unaffected. `SPEC.md` ties session revocation only to password change, account disable and the demo-hash replacement by seed.
- The demo user is excluded from nothing special: a verifying demo hash that is not locked format gets replaced by the next seed with its sessions deleted (existing contract); a rehash on login would only race with that, and the compare-and-set makes the race harmless (either side's write wins whole, the seed's session delete still runs inside its own transaction).

### 6.6 Tests that protect this section (13)

Login succeeds for a valid `m=4096` hash, an `argon2i` hash and an `argon2d` hash of a known password (generated in the test), and for the locked format. Login returns the byte-identical `401` for each malformed shape that makes `verify` throw and each that returns `false`. A source check proves the login code path does not import `isLockedFormatHash`.

## 7. Local cookie-authenticated development

### 7.1 Facts that decide this

- Production serves Angular and Express from one origin; credentialed CORS is **not** mounted in production (`SPEC.md` lines 315-316; `app.ts:44-52`).
- Outside production the API allowlists exactly `CLIENT_ORIGIN` (default `http://localhost:4200`) with credentials (`app.ts:44-52`).
- Local cookie name is `formline_session`, no `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain` (`SPEC.md` lines 309-310).
- The Compose app runs `NODE_ENV=production`, so it is same-origin and has no CORS; it is not the dev API (`docker-compose.yml`, `M1-verification.md` carry-forward).
- Cookies are not isolated by port. `http://localhost:4200` and `http://localhost:3000` are **cross-origin** but **same-site**, so a `SameSite=Lax` cookie set by the API is sent on credentialed requests from the Angular page. `http://127.0.0.1:4200` calling `http://localhost:3000` is **cross-site**, so a Lax cookie is not sent on its non-navigation requests and the Origin allowlist rejects it. The practical rule: use `localhost` everywhere and never `127.0.0.1`. (Browser behavior, to be confirmed in the manual browser check, 7.4.)

### 7.2 Options

| Option | How | Pros | Cons |
| --- | --- | --- | --- |
| **A. Angular dev-server proxy (recommended, D11)** | `proxy.conf.json` maps `/api` to `http://localhost:3000`; client code always calls the relative URL `/api/...`; `angular.json` `serve.options.proxyConfig` | One client code path for dev and production; no `environment` files; browser sees one origin, so no preflight and the cookie is host-only on `localhost:4200` | Depends on the dev server forwarding `Origin` unchanged (unverified); CORS code path is not exercised in the browser |
| B. Direct credentialed CORS | Client uses an absolute dev API base URL (`http://localhost:3000`) and `withCredentials: true`; the existing `cors({ origin: CLIENT_ORIGIN, credentials: true })` is used | Matches `SPEC.md` wording exactly; the CORS path is exercised for real | Needs a dev/production base-URL switch (build `fileReplacements` or runtime derivation); preflights for every mutating call because of the custom header |
| C. Separate non-production API on another host | Not proposed | n/a | More moving parts |

Both A and B require the same server behavior and both keep the CORS mount that already exists. With A the browser's `Origin` on a proxied POST is `http://localhost:4200`, which the dev allowlist (`CLIENT_ORIGIN`) accepts. If the proxy turns out to rewrite `Origin`, fall back to B. That fallback is why the plan keeps the credentialed CORS mount.

### 7.3 Exact settings (both options)

| Item | Value |
| --- | --- |
| Start order | `docker compose up -d db`; in `server/`: `npm run dev` (root `.env`: `NODE_ENV=development`, `CLIENT_ORIGIN=http://localhost:4200`, `TRUST_PROXY_HOPS=false`); in `client/`: `npm start` |
| Browser URL | `http://localhost:4200` only |
| API origin seen by the server | `Origin: http://localhost:4200` on state-changing calls (must equal `CLIENT_ORIGIN` exactly; a trailing slash or `127.0.0.1` fails) |
| Cookie | `formline_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`, no `Secure`, `Max-Age` per D9 |
| Angular requests | Interceptor adds `X-Formline-Request: 1` on POST/PUT/PATCH/DELETE; adds `withCredentials: true` (required for option B, harmless for option A) |
| CORS (option B) | `Access-Control-Allow-Origin: http://localhost:4200`, `Access-Control-Allow-Credentials: true`; the `cors` package reflects the requested headers on preflight (to be confirmed by the slice 1 preflight test, since the custom header forces a preflight) |
| `trust proxy` | `false` locally (default). With option A the API sees `127.0.0.1` for every client; rate limits still work, they just share one key locally |
| HTTP versus HTTPS | Local development is HTTP. The `Secure` flag and the `__Host-` prefix are selected only by `NODE_ENV === "production"` (`env.ts` already carries `NODE_ENV`). There is **no** environment switch that weakens production cookies and **no** authentication bypass |

### 7.4 Manual browser check (owner-run; API-client tests do not prove this)

Record the result in the new verification rows (13.3). Steps: start the three processes; open `http://localhost:4200/register`; register; in DevTools Application, Cookies, confirm `formline_session` with HttpOnly and no Secure; reload `/dashboard` and stay signed in; Logout clears the cookie; repeat after opening `http://127.0.0.1:4200` and record that login is refused there (expected failure, documents the hostname rule); confirm the proxy forwards `Origin` (a `403 ORIGIN_NOT_ALLOWED` on login from `localhost:4200` through the proxy disproves option A).

### 7.5 CSRF analysis

Layers, all required by `SPEC.md`:

1. `SameSite=Lax` cookies are not sent on cross-site POST, PUT, PATCH or DELETE requests.
2. State-changing requests need an `Origin` that exactly matches the allowed origin. A missing or `null` `Origin` is rejected, so non-browser callers (curl, supertest) must send one. This also blocks login CSRF.
3. `X-Formline-Request: 1` is a custom header; a cross-origin page cannot send it without a successful preflight, and production has no CORS.
4. `express.json` parses only `application/json`; form-encoded and `text/plain` cross-site form posts produce an empty body and fail validation.
5. No state change on GET.

No synchronizer or double-submit CSRF token is proposed; these layers match the locked spec and a token adds a second state to keep consistent between Angular and Express. Residual risk: same-site but cross-origin attackers (another app on `localhost` ports in development, or a sibling subdomain). The production cookie is host-only (`__Host-`), and dev exposure is local only.

## 8. Sessions, cookies and production cookie behavior

### 8.1 Creation

- Token: `crypto.randomBytes(32)`, encoded `base64url`, used as the cookie value.
- Stored: SHA-256 of the token (hex) in `Session.tokenHash`. The raw token is never stored, logged or returned in a body.
- Row: `id` default uuid v7, `userId`, `createdAt` default, `lastSeenAt = now`, `expiresAt = now + 7 days` (absolute lifetime, `SPEC.md` line 304). `lastSeenAt` and `expiresAt` have no schema default, so the code supplies both.
- A new token on every login and register (`SPEC.md` "Issue a new session token on login").
- Hashing a 256-bit random token with unsalted SHA-256 is appropriate (the input is high-entropy; no password-style stretching needed). Lookup is by unique `tokenHash`, so there is no secret comparison to make constant-time.

### 8.2 Authentication middleware (`requireAuth`)

1. Read the session cookie by the environment's cookie name. Missing: `401 UNAUTHENTICATED`.
2. Hash it, `findUnique({ where: { tokenHash } })` with the user (select only `id`, `email`, `name`).
3. Not found: `401`.
4. Expired when `now >= expiresAt` (absolute) or `now - lastSeenAt >= 24h` (idle): delete the row (`deleteMany` by id so a concurrent delete does not throw), clear the cookie, `401` (`SPEC.md` line 300).
5. Otherwise, if `lastSeenAt` is older than 5 minutes, `updateMany({ where: { id, lastSeenAt: { lt: now - 5min } }, data: { lastSeenAt: now } })` (a conditional update, so concurrent requests do not all write). Idle timeout is 24 hours and never extends past `expiresAt`.
6. Attach `{ userId, sessionId }` to the request in a typed way (no `any`).

Consequence of the 5-minute write granularity: the stored `lastSeenAt` can be up to 5 minutes behind real last use, so a session can be treated as idle up to 5 minutes earlier than 24 hours of true inactivity. This is inherent in the spec and not a defect; it is recorded so the idle-timeout test uses a margin.

`401` responses send no `WWW-Authenticate` (`SPEC.md` line 302), for protected routes and for login.

### 8.3 Cookie attributes

| Environment | Name | Flags |
| --- | --- | --- |
| `NODE_ENV=production` | `__Host-formline_session` | `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain` |
| otherwise (`development`, `test`) | `formline_session` | `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Secure`, no `Domain` |

- `Max-Age`: **D9** (recommended: 7 days, equal to the absolute lifetime, set at login and never refreshed; the idle rule is enforced server-side).
- Clearing: send the cookie again with the same name, `Path=/`, the same `Secure`, `HttpOnly` and `SameSite`, and an expired `Max-Age`/`Expires`. A cleared `__Host-` cookie that omits `Secure` or `Path=/` is ignored by browsers, so the clear header is tested for exact attributes.
- Behind Render the process sees plain HTTP from the proxy. The cookie is set with an explicit `secure: true`, **not** `secure: "auto"`, so correctness does not depend on `trust proxy` for cookies. `trust proxy` matters only for client IP in rate limiting.
- No token or session id in `localStorage`, in a body, or in a URL.

### 8.4 Production-like HTTP caveat (D12)

The Compose stack runs `NODE_ENV=production` over `http://localhost:3000`. The production cookie is `Secure` with the `__Host-` prefix. Whether a given browser accepts and returns such a cookie on plain-HTTP `localhost` is **not verified** (2.7). Options: (a) accept and document that browser login against Compose is verified only in a browser that treats `localhost` as a secure context, plus a header-level check (`Set-Cookie` attributes) for the rest; (b) add an environment switch that drops `Secure` in production, which this plan **rejects** because it makes production cookie security depend on one more variable; (c) front Compose with local HTTPS, which adds tooling. Recommendation: (a), verified once by the owner in a real browser, and the production behavior verified for real on the HTTPS Render URL in Milestone 4.

### 8.5 Logout and the `Session(userId)` index

- Logout: state-changing request (Origin and header guards apply), delete the session named by the cookie (`deleteMany` by token hash), clear the cookie (exact attributes, 8.3). Behavior when there is no valid session is D8 (recommended: still `204` and clear the cookie, so a stale browser cookie is removable and the client always ends signed out).
- The only queries by `userId` are the existing seed `DELETE ... WHERE userId` (rare, deploy time, `M1-module-2-plan.md` line 240) and the future user-delete cascade. Module 3 has no logout-all and no cleanup job. **Recommendation (D17): no `Session(userId)` index, therefore no schema change and no migration in Module 3.** Expired sessions that are never presented again stay in the table until a cleanup exists (known limit; creation is bounded by the register and login rate limits).

### 8.6 Demo password replace invalidates the cookie

`SPEC.md` line 203 and the Module 3 verification row. The fixture must force the replace branch, because a reseed with an unchanged valid hash keeps the hash and the sessions:

1. `runSeed` on `formline_test` (creates or confirms the demo user).
2. Log in as `demo@formline.app` with `FormlineDemo2026!`; capture the cookie.
3. Assert the session row exists for the demo user.
4. Corrupt the stored hash with a direct SQL update (for example to a value that is not locked format), **without** deleting the session.
5. `runSeed` again; assert `passwordReplaced === true` (`run-seed.ts:23`) and the demo session count is `0`.
6. Reuse the cookie on `GET /api/auth/me`: expect `401 UNAUTHENTICATED`.
7. Log in again with the demo password: succeeds (the replacement hash verifies).

Tests run sequentially (`vitest.config.ts:6`), so no other file races on the shared demo user. The test restores nothing else: the step-5 reseed leaves the demo user valid.

## 9. Request security, rate limits, headers and CSP

### 9.1 Origin and header guards

- Methods guarded: POST, PUT, PATCH, DELETE under `/api`. Applied at the router level so Milestone 2 and 3 routes inherit it. (Public submission `POST /api/public/forms/:slug/submissions` is same-origin in this MVP and therefore passes; embedding a form on another site is out of scope.)
- **Expected origin (D10).** `SPEC.md` does not define it. Options: (1) compare `Origin` to the request's own origin derived from `Host` and the proxy-aware scheme (no configuration, depends on `trust proxy` correctness); (2) a new required env var; (3) reuse `CLIENT_ORIGIN` as the single allowed origin in every environment, and make production **fail fast at startup** unless `CLIENT_ORIGIN` is explicitly set. Recommendation: option 3. It adds no variable, is deterministic, and is testable. It requires setting `CLIENT_ORIGIN` for Compose (`http://localhost:3000`) and for Render (the service's HTTPS URL, known only after the service exists) in the implementation slice. The trade-off is that a custom domain later needs an env change.
- The comparison is exact string equality against the normalized allowed origin (`new URL(x).origin`).

### 9.2 Rate limits (`SPEC.md` lines 321-327), memory store

| Limit | Key | Counts | Window and cap | Response |
| --- | --- | --- | --- | --- |
| Login, per IP | `req.ip` | responses with status >= 400 (400, 401, 413) | 10 per 15 min | `429 RATE_LIMITED` |
| Login, per pair | `(req.ip, normalized email)`; applied after validation so the key uses the normalized value | failures only | 10 per 15 min | `429 RATE_LIMITED` |
| Register, per IP | `req.ip` | all attempts | 5 per hour | `429 RATE_LIMITED` |

Notes:

- The pair key is built from the **submitted** email, whether or not the account exists, so a `429` reveals nothing about account existence.
- Limiters are constructed inside `createApp` (not at module level) so each test app has fresh counters.
- A `Retry-After` header is added on `429`; the `RateLimit-*` header set is a small decision for the implementer to confirm against `express-rate-limit@8.7.6` types (`retryAfter`, `handler` exist, 2.3).
- `SPEC.md` already records that with equal thresholds the pair limit adds no separate blocking threshold for one IP and one email; this plan does not alter that.
- `trust proxy` is `1` in production (`env.ts:20`); the live client-IP behavior is verified in Milestone 4, as `SPEC.md` already says.

### 9.3 Body handling

`express.json({ limit: "100kb" })` mounted on the auth routes only. Oversized: `413 PAYLOAD_TOO_LARGE`; malformed JSON: `400 BAD_REQUEST` (both already mapped by `error-handler.ts:10-34`, re-expressed in the envelope).

### 9.4 Response caching

Authenticated and auth responses should carry `Cache-Control: no-store` so a browser back-navigation after logout does not show stale user data (cheap, one middleware on `/api`). Recommendation, minor, listed under D18-style small items in section 15.

### 9.5 Production CSP (D13)

Today `helmet({ contentSecurityPolicy: false })` (`app.ts:37-41`). `SPEC.md` requires "a CSP that works with the built Angular app".

Known: the Angular builder inlines critical CSS by default (`inlineCritical: true`, schema line 243-246); the inlined output relies on an `onload` attribute on the stylesheet link, which an inline-handler-blocking CSP rejects; `autoCsp` exists but is flagged experimental (`schema.json:63-65`). Angular components also inject `<style>` elements at runtime.

| Option | Policy sketch | Pros | Cons |
| --- | --- | --- | --- |
| **1. Self-only scripts, `unsafe-inline` styles (recommended)** | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`, and `inlineCritical: false` in the production build config | Simple, no per-request work; scripts, the part that matters most for XSS, stay strict | `unsafe-inline` for styles is a known, accepted weakening |
| 2. `autoCsp` (hash-based) | Builder generates hashes for inline scripts | Stricter scripts without nonces | Experimental in the installed builder; the hashes must reach the HTTP header (needs `index.html` handling at serve time) |
| 3. Per-request nonce | `ngCspNonce` plus a templated `index.html` | Strictest | Requires templating `index.html` per request, defeating plain static serving |

All of this is **unverified until the built output is inspected** (2.7). The slice must read the built `index.html`, load the built app with the policy in a real browser, and confirm zero CSP violations in the console. The policy must not allow `'unsafe-eval'`.

### 9.6 Static serving and SPA fallback

Express serves the Angular build (`express.static`, long-lived cache for hashed assets, `no-cache` for `index.html`) and falls back to `index.html` for non-`/api` `GET` requests that accept HTML. `/api/*` never falls back: an unknown API route stays a JSON `404 NOT_FOUND`. `createApp` receives the static directory through its options object (the existing `AppOptions` pattern), so tests can point at a temporary directory and do not need a client build.

## 10. Angular shell

- New dependency: `@angular/router@22.3.4` (exact pin). Needed for `/login`, `/register`, `/dashboard`, guards, and the post-login redirect. **D14.** `@angular/forms` is optional: two small forms can use signals and plain `input`/`submit` events. Recommendation: router only, no forms package.
- HTTP: `provideHttpClient(withInterceptors([...]))` (HttpClient lives in `@angular/common/http`, already installed; confirm at typecheck).
- Interceptor: adds `withCredentials: true` and, on POST/PUT/PATCH/DELETE, `X-Formline-Request: 1`. On a `401` from any request **except `POST /api/auth/login`**, it clears auth state and navigates to `/login`. A `401` from login is returned to the Login page, which shows the generic message and stays on `/login` (`SPEC.md` line 136). `POST /api/auth/register` errors (`400`, `409`, `429`) stay on the Register page.
- Auth state: one `AuthService` holding `user: Signal<User | null | undefined>` (`undefined` = not yet known). An app initializer calls `GET /api/auth/me` once: `200` sets the user, `401` sets `null` (not an error, no redirect loop), a network or 5xx failure sets an explicit error state the shell can show. The guards wait for the initial result, so a hard refresh on `/dashboard` neither flashes the dashboard nor redirects a signed-in user.
- Staleness: any later `401` anywhere resets the state through the interceptor, so a session that expired in another tab leads to `/login` on the next request. After logout the state is cleared on success; on a failed logout request the UI stays signed in and shows a generic error (it does not pretend to be signed out while the server session lives).
- Routes: `/login` and `/register` (a signed-in visitor is sent to `/dashboard`; minor, recommended), `/dashboard` (auth guard), default redirect to `/dashboard`, a wildcard to `/login`-or-`/dashboard` by state.
- Login page: email, password, **Use Demo Account** button that fills `demo@formline.app` and `FormlineDemo2026!` into the inputs and does **not** submit (`SPEC.md` line 222). The credentials are public by design (`SECURITY.md`).
- Register page: the helper text reads exactly **At least 15 characters** (`SPEC.md` line 136). Fields per D5. Field errors come from `details.fields`; `409` shows a generic "already registered" message; `429` shows a try-again message.
- Dashboard shell: signed-in user email or name and a Logout control. Nothing else (forms list is Milestone 3).
- Styling follows the existing Tailwind setup and the "white canvas, subtle borders" rule (`AGENTS.md`).
- The dev proxy file and the `angular.json` `serve.options.proxyConfig` entry are client config, covered by D11 and the angular.json approval in the gates.

## 11. Production migration delivery

### 11.1 Does this gate Module 3?

**No.** Module 3 adds no schema change and no migration (8.5). Local development and CI already run `prisma migrate deploy` against a database (`ci.yml:77`). The decision gates the first deploy that needs migrations, which is Milestone 4 (the `init` migration already is one). The plan records it here because Module 3 changes the `Dockerfile`, and that change must not make migration delivery harder.

### 11.2 Facts

- Migrations live in `server/prisma/migrations` and are copied into the runtime image (`Dockerfile:33-34`). The generated client is produced at image build (`Dockerfile:16`).
- The image start command only starts the server (`Dockerfile:43`). `render.yaml` defines no release or pre-deploy command.
- The Prisma CLI is in the image accidentally and a `migrate status` run failed there (no OpenSSL, non-root cannot write engine files). `migrate deploy` itself was not run in the image (`Dockerfile:28-32`; `M1-verification.md` notes). The image is not a validated migration runner.
- `SPEC.md` line 10 says the human engineer "owns database migrations"; `SPEC.md` section 3 and `AGENTS.md` forbid agents running production migrations.

### 11.3 Options

| Option | When it runs | Runs once? | Artifact alignment | Failure behavior | Verdict |
| --- | --- | --- | --- | --- | --- |
| A. Platform pre-deploy command (Render) in `render.yaml` | Before each new version starts | Yes, one command per deploy | Runs from the same image, so migrations and client match | A failing command blocks the deploy | Needs the image fixed first (OpenSSL, writable engine path), and free-plan availability is unverified |
| B. Separate `migrate` image stage or job | Before deploy, by the owner or pipeline | Yes if triggered once | Built from the same commit, with a full Prisma CLI | Pipeline or owner sees the failure before deploy | Clean, adds a Dockerfile target and a trigger |
| C. CI deploy job runs `migrate deploy` with a production secret | After merge, before triggering the deploy | Yes | Checkout commit equals the deployed commit | Job fails, deploy not triggered | Puts a production database credential in GitHub and needs external database access |
| D. Owner runs `prisma migrate deploy` from a workstation | Before the deploy, manually | Yes | Owner must run it from the deployed commit | Owner sees the error and stops | Simplest, fits "owner owns migrations"; needs the external connection string and discipline |
| E. Run inside the app start command | Every start of every instance | **No** (every replica and restart) | Tooling must exist in the runtime image | A failure crash-loops the app | **Rejected**: races across instances and overlapping deploys, requires DDL privileges at runtime, and the image is not a migration runner |

### 11.4 Recommendation (not an approved decision, D16)

Decide before the Milestone 4 deploy slice. Default proposal: option D for the first deploy, with B or A reconsidered when the project wants an automated release step (Milestone 4 also wants a seed on deploy, which should reuse the same mechanism, `SPEC.md` Milestone 4). In every option:

- Order: back up (when the platform allows), apply migrations, then deploy the application version that needs them.
- Migrations are **forward-compatible**: expand then contract. A migration that the previous application version cannot run against must not ship in the same release as the code that needs it.
- Prisma Migrate has no down migrations. Recovery from a bad migration is a forward-fix migration or a restore from backup. Whether the free Render database offers backups is unverified.
- A failed migration leaves Prisma Migrate's history in a failed state that must be resolved deliberately (documented Prisma behavior, to be confirmed against 7.10.1 before the decision).
- Development-only commands stay development-only: `test:reset` is guarded by database name and loopback host (`reset-test-database.ts`, `test-database.ts`), and `npm run prisma:migrate` is `prisma migrate deploy`. The production connection string must never be placed in the local root `.env` or in CI for tests; the owner supplies it inline for a single command. No script in the repository wraps `migrate reset` against a non-test database.
- The Module 3 `Dockerfile` change must keep `COPY --from=build /app/prisma` and `prisma7.config.ts` in the runtime image so a later decision (A or B) is not made harder.

## 12. Security considerations and abuse cases

| Abuse case | Defense | Residual risk |
| --- | --- | --- |
| Credential guessing from one IP | IP limiter 10 failures per 15 min | Many IPs are not capped (`SPEC.md` known limitation) |
| Locking the shared demo account | Pair key includes IP; no global lockout | Per `SPEC.md` |
| Account enumeration through login | Identical 401 body and headers, dummy verify, validation independent of account | `409` on register is a documented disclosure |
| Enumeration through register | Accepted by `SPEC.md` (generic register response reconsidered with email verification) | Accepted |
| Enumeration through timing | Equal Argon2 work on all paths; dummy verify after a throw (D4) | Database read jitter |
| Session theft by script | `HttpOnly`; no token in storage or bodies; CSP with `script-src 'self'` | XSS in an allowed script |
| CSRF / login CSRF | Section 7.5 layers | Same-site cross-origin on `localhost` in development |
| Session fixation | New random token on every login, incoming session deleted | None identified |
| Stale session after demo hash replace | Seed deletes sessions in the same transaction (Module 2) plus the 8.6 test | None identified |
| Oversized or hostile input | 100kb auth body, email 254, password 128 code points, `400` before hashing | Hash work for allowed inputs |
| Unlimited successful logins running Argon2 (public demo password) | `SPEC.md` says successful logins do not count; native hashing is asynchronous | Memory and latency under a flood is **unmeasured**; D20 |
| Demo email squatting before the first seed | D7 (reserve the demo email at register) | Without D7 a visitor could register `demo@formline.app` on an unseeded database; the next seed would then take over that row |
| Log leakage | Redacted error handler; tests that capture all console output while a distinctive password, cookie and token are used and assert none appears | Third-party library logging is assumed quiet; the test covers what runs |
| Information in errors | Section 4 envelope; stack, SQL and hash checks | None identified |

Argon2 hashing runs through the library's asynchronous native path. No claim is made here about how many concurrent verifications a small instance tolerates; that is measured in Milestone 4 on the deploy host (`SPEC.md` line 289).

## 13. Implementation slices, acceptance criteria and tests

The slices are reviewed in this order. Whether they land as one PR or several is D19 (Module 1 and 2 used one PR per module).

### 13.1 Slices

**Slice 1: error envelope and request guards**

- Behavior: envelope (section 4); 404 fallback and `errorHandler` rewritten; Origin and header guards; auth-scoped JSON body limit; `Cache-Control: no-store` on `/api`.
- Likely files (existing): `server/src/error-handler.ts`, `server/src/app.ts`, `server/src/app.test.ts`, `server/src/env.ts` (D10 fail-fast in production). New files are named in the slice review; the repository has no existing `routes/` or `middleware/` directory (`server/src` is flat apart from `seed/` and `testing/`), so the layout is an implementation-slice decision the owner reviews.
- Dependencies: none. No new package.
- Tests: section 13.2, groups E and G.

**Slice 2: auth core**

- Behavior: session helpers (token, hash, create, resolve, delete); `requireAuth`; register, login, logout, me; password rules and blocklist; rate limiters; dummy hash.
- Likely files: new auth modules and tests under `server/src`, `server/src/app.ts` (mounting), a blocklist data file (D6). No schema change.
- Dependencies: slice 1; `password.ts` unchanged.
- Tests: groups A to D, F, H.

**Slice 3: client shell**

- Behavior: section 10; dev proxy (D11).
- Likely files: `client/src/app/*` (new pages, services, interceptor, guards, routes), `client/src/app/app.config.ts`, `client/src/app/app.html`, `client/angular.json` (proxy), `client/package.json` and lockfile (router, D14).
- Dependencies: slice 2 contract.
- Tests: group I (see D15).

**Slice 4: image, static serving, CSP**

- Behavior: Docker client stage and copy; `express.static` with SPA fallback; production CSP; Compose and Render `CLIENT_ORIGIN` (D10).
- Likely files: `Dockerfile`, `server/src/app.ts` (options for the static directory), `docker-compose.yml`, `render.yaml`, optionally `.github/workflows/ci.yml` (smoke step, D18).
- Dependencies: slice 3 (client build must exist), slice 1 (guards).
- Tests: group J.

**Slice 5: verification record**

- Behavior: add the proposed rows of 13.3 to `M1-verification.md` (owner approval), fill the Module 3 rows from owner runs.

### 13.2 Test matrix (every row is an observable assertion)

All server tests run against `formline_test` through `readTestEnv()` with unique emails per test and delete the users they create.

**A. Registration**

| ID | Assertion |
| --- | --- |
| A1 | Valid email and a 15-code-point password: `201`, body has `user.id/email/name` and no `passwordHash`, `Set-Cookie` present, one `Session` row exists whose `tokenHash` equals SHA-256 of the cookie value and differs from the cookie value |
| A2 | Stored `passwordHash` matches `^\$argon2id\$v=19\$m=19456,t=2,p=1\$` and `verifyPassword` accepts the password |
| A3 | `"  Mixed.Case@Example.COM "` registers as `mixed.case@example.com`; a second registration with `mixed.case@EXAMPLE.com` returns `409 EMAIL_ALREADY_REGISTERED`; login with either casing succeeds |
| A4 | 14 code points: `400 VALIDATION_FAILED`, `details.fields` contains `{path:"password", code:"PASSWORD_TOO_SHORT"}`; 129 code points: `PASSWORD_TOO_LONG`; 15 and 128 code points succeed |
| A5 | Composed (`é`) and decomposed (`e` + U+0301) forms count as the same length and authenticate each other after NFC |
| A6 | A blocklisted password and `FormlineDemo2026!` return `400 PASSWORD_COMMON` |
| A7 | Two concurrent registrations of the same email: exactly one `201`, the other `409`; exactly one `User` row |
| A8 | Malformed email, missing fields, wrong types: `400 VALIDATION_FAILED`; body contains no echo of the submitted password |
| A9 | `demo@formline.app` register returns `409` (if D7 approved), with and without a demo row present |

**B. Login**

| ID | Assertion |
| --- | --- |
| B1 | Correct credentials: `200`, new `Session` row, cookie set, body has `user` and no hash |
| B2 | Unknown email, wrong password, corrupt stored hash (each shape that makes `verify` throw), stored hash for which `verify` returns `false`: all return status `401`, byte-identical body `INVALID_CREDENTIALS`, the same header names (ignoring `Date`), and no `Set-Cookie` |
| B3 | Valid legacy hashes (`m=4096`, `argon2i`, `argon2d`, generated in the test with `argon2` directly) of a known password: login `200` (D3) |
| B4 | Source check: the new login code does not import `isLockedFormatHash` and does not import `argon2` directly |
| B5 | A stub that makes the user lookup throw returns `500 INTERNAL_ERROR`, not `401`; a stub that makes the session insert throw returns `500` |
| B6 | A spy on the password module shows exactly one `verifyPassword` call for an unknown email (dummy verify) and, when `verifyPassword` throws, a second dummy call if D4 is approved |
| B7 | Two logins create two distinct tokens and two rows; a login with an incoming valid cookie deletes the old row (if the 5.3 step 7 recommendation is approved) |
| B8 | Login with a 129-code-point password returns `400`, independent of account existence; a short password for an existing account is not rejected for length (no login minimum) |
| B9 | Emitted log lines (all of `console.log/info/warn/error`) never contain the submitted password, the cookie value, the token hash or `$argon2` |

**C. Rate limits**

| ID | Assertion |
| --- | --- |
| C1 | After 10 failing logins from one IP the 11th returns `429 RATE_LIMITED` with `Retry-After`; 10 successful logins before it do not consume the budget |
| C2 | After 10 failures for one `(IP, email)` pair that IP-limit aside, that pair returns `429`, while a different simulated IP and the same email can still log in (using the `X-Forwarded-For` path with `trust proxy` configured for the test app) |
| C3 | The 6th register from one IP within the window returns `429` |
| C4 | A `429` for an unknown email and for a known email differ in nothing observable |

**D. Sessions**

| ID | Assertion |
| --- | --- |
| D1 | `GET /api/auth/me` with a valid cookie returns the user; no cookie, garbage cookie, unknown token: `401 UNAUTHENTICATED`, no `WWW-Authenticate` header |
| D2 | A session with `expiresAt` in the past returns `401`, its row is deleted, and the response clears the cookie |
| D3 | A session with `lastSeenAt` older than 24 hours (margin for the 5-minute granularity) returns `401` and the row is deleted; a session at 23 hours is accepted |
| D4 | A session older than 7 days by `expiresAt` returns `401` even when `lastSeenAt` is recent |
| D5 | `lastSeenAt` is not rewritten within 5 minutes and is rewritten after 5 minutes |
| D6 | Logout deletes the row, the `Set-Cookie` clears with the exact attributes of 8.3, and the same cookie then gets `401` |
| D7 | Logout without a valid session behaves per D8 |
| D8 | Production configuration emits `__Host-formline_session` with `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, and no `Domain`; development and test configuration emit `formline_session` with no `Secure` |
| D9 | The demo replace scenario of 8.6, steps 1 to 7 |
| D10 | The database never contains the raw token (search the `Session` table for the cookie value) |

**E. Request guards**

| ID | Assertion |
| --- | --- |
| E1 | POST to login with no `Origin`, with `Origin: null`, and with a foreign origin: `403 ORIGIN_NOT_ALLOWED`, no rate-limit counter consumed, no session created |
| E2 | Correct `Origin`, missing `X-Formline-Request`: `403 CLIENT_HEADER_REQUIRED`; wrong value `0`: same |
| E3 | `GET /api/auth/me` and `GET /api/health` work without `Origin` or the custom header |
| E4 | Body of 101 KiB to login: `413 PAYLOAD_TOO_LARGE`; to a non-auth route the 100kb limit is not applied by this module |
| E5 | `Content-Type: text/plain` or form-encoded POST: `400 VALIDATION_FAILED` and no account created |
| E6 | CORS preflight from the allowed origin with `Access-Control-Request-Headers: x-formline-request, content-type` succeeds with credentials allowed in `development`; no CORS headers in `production` |

**F. Error envelope**

| ID | Assertion |
| --- | --- |
| F1 | Every code in the 4.4 table is produced by at least one test and each body equals the exact envelope (including no extra keys) |
| F2 | An `async` route that throws and a synchronous throw both produce the `500` envelope; the log line contains only method, path and error class |
| F3 | No error body contains `stack`, `at `, SQL fragments, `$argon2`, `Prisma`, or the submitted password |
| F4 | Unknown `/api/*` path: `404 NOT_FOUND` envelope; SPA fallback (slice 4) does not apply to it |

**G. Process and CORS configuration**

| ID | Assertion |
| --- | --- |
| G1 | Production startup without an explicit `CLIENT_ORIGIN` fails (if D10 option 3); with it set, the Origin guard accepts that origin only |
| G2 | `trust proxy` remains `1` in production and `false` locally (existing test stays) |

**H. Helper reuse**

| ID | Assertion |
| --- | --- |
| H1 | Source check: the new auth code imports `hashPassword` and `verifyPassword` from `password.ts` and contains no `normalize("NFC")` and no `argon2` import |

**I. Client (D15)**

| ID | Assertion |
| --- | --- |
| I1 | Typecheck, lint and production build pass (CI) |
| I2 | Manual browser script (owner): sign-in at `/login` shows the generic error on `401` and the URL stays `/login`; **Use Demo Account** fills both fields and does not navigate; `/dashboard` while signed out redirects to `/login`; signed in, reload keeps the session; Logout returns to `/login` and `/dashboard` then redirects; session expiry (delete the row in `psql`) leads to `/login` on the next navigation; register page shows **At least 15 characters** |
| I3 | If a client test runner is approved (D15): unit tests for the guard, the interceptor 401 rule (login excluded) and `AuthService` initialization states |

**J. Image and CSP**

| ID | Assertion |
| --- | --- |
| J1 | `docker build` succeeds; the image contains the Angular `index.html` and the hashed assets; `GET /` returns it; an unknown non-API path returns `index.html`; an unknown `/api/x` returns the JSON `404` |
| J2 | Response `Content-Security-Policy` equals the approved policy and contains no `unsafe-eval` and no `unsafe-inline` in `script-src` |
| J3 | Owner browser check on the built app (Compose or the production image): app renders, **zero CSP violations** in the console, login works over the cookie rules of D12 |
| J4 | The image still contains `prisma/` and `prisma7.config.ts` and still runs as `node` (existing Docker rows) |

### 13.3 Verification rows

`M1-verification.md` already has Module 3 rows for most `SPEC.md` requirements (lines 53-92 of that file). The following behaviors from this plan have **no row yet** and are proposed additions, **pending owner approval to edit that file** (the two source prompts for this plan disagreed on whether to edit it; this plan does not):

| Proposed row | Expected result |
| --- | --- |
| Error envelope shape | Every error response has the exact `{ error: { code, message, details? } }` shape, only codes from the contract, and no internal data |
| Login with legacy hash | A valid non-locked-format Argon2 hash that verifies the password logs in; `isLockedFormatHash` is not used as a gate |
| Login with unverifiable hash | Hashes that make `argon2.verify` throw or return `false` all produce the identical generic `401`, never `500`; database failure produces `500`, not `401` |
| Local cookie flags | In development and test the cookie is `formline_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Secure` |
| Cookie clearing | Logout and expired-session `401` clear the cookie with attributes the browser accepts (including the `__Host-` form) |
| Local browser cookie auth | Register, reload, logout work in a real browser through the documented development setup |
| Static serving and SPA fallback | Built Angular served by Express; `/api` never falls back to `index.html` |
| Hostname rule | The documented `localhost` rule is recorded, including the observed refusal on `127.0.0.1` |

### 13.4 CI and verification requirements

- The existing CI job already runs typecheck, lint, test and build for server and client and a `docker build`; slices 1 to 3 need no workflow change.
- Slice 4 can optionally add one CI step that runs the built image without a database and checks `GET /` and the CSP header (D18). It changes `.github/workflows/ci.yml` and needs a separate named approval.
- Required evidence before the module is accepted: a green CI `verify` run on the final head, the owner-run server `typecheck`, `lint`, `test`, `build`, client `typecheck`, `lint`, `build`, the Docker build and run, and the manual browser rows (I2, J3). No check is reported as passed until its output has been seen.
- Owner commands (none executed by the agent), working directory `server/`:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

```powershell
# client/
npm run typecheck
npm run lint
npm run build
```

```powershell
# repository root, with `docker compose up -d db` running
docker build -t formline-m3 .
```

The browser steps are in 7.4 and I2.

## 14. Risks

Ranked by impact if wrong.

1. **Production Origin source undefined (D10).** Without a decision the guard either rejects all production traffic or is trivially bypassed.
2. **Hash handling mistakes at login** (gating on `isLockedFormatHash`, or letting a throw become `500`). Highest-priority tests are B2 to B4.
3. **Cookie behavior differs in a real browser** from supertest. Mitigated by the manual browser script (7.4, I2, J3), which the owner must run.
4. **`__Host-` and `Secure` on HTTP Compose (D12)** and the unverified dev-proxy `Origin` forwarding (7.2).
5. **CSP breaks the built app** (inline critical CSS, runtime styles). Mitigated by inspecting the built output and a browser console check.
6. **Argon2 load from successful logins (D20)**, unmeasured.
7. **New client dependency (D14)** and absence of a client test runner (D15).
8. **Demo email squatting on an unseeded database (D7).**
9. **Envelope churn** touches four existing assertions; reviewable but visible.

## 15. Decision register

Statuses: **Recommendation** (agent proposal, not approved), **Open** (no recommendation made because it is product intent), **Approved** (none yet; this plan was just written).

| ID | Decision | Options | Recommendation | Status |
| --- | --- | --- | --- | --- |
| D1 | Error envelope shape and request id | A flat string with extras, B nested object, C problem+json; request id yes or no | B, no request id | Recommendation |
| D2 | Login password validation (no minimum, maximum 128 code points) | with or without a minimum at login | No minimum, keep maximum | Recommendation |
| D3 | Legacy valid hash handling | accept, accept and rehash, reject | Accept, no rehash now; rehash with the first parameter change | Recommendation |
| D4 | Dummy verify after a throwing verify; delete incoming session at login | yes or no each | Yes to both (small) | Recommendation |
| D5 | Register fields (`User.name` is required, `SPEC.md` silent) | name, email, password; or derive name from the email local part; or other | **No recommendation** (product wording and layout) | Open |
| D6 | Blocklist source, size, case handling | public list (license check) versus a short curated list; case-insensitive or exact | Entries of 15+ characters only; case-insensitive match; source chosen by the owner | Open (source) / Recommendation (rest) |
| D7 | Treat `demo@formline.app` as reserved at register (`409`) | yes or no | Yes | Recommendation |
| D8 | Logout without a valid session | `204` and clear the cookie, or `401` | `204`, idempotent | Recommendation |
| D9 | Cookie lifetime | session cookie, or `Max-Age` 7 days | 7 days, set at login only | Recommendation |
| D10 | Expected origin in production | derive from Host, new env var, reuse `CLIENT_ORIGIN` with fail-fast | Reuse `CLIENT_ORIGIN`, required in production | Recommendation |
| D11 | Local development transport | A proxy, B direct CORS | A, B as fallback | Recommendation |
| D12 | Compose (HTTP) and the `__Host-` cookie | accept and document, drop `Secure` via a switch, local HTTPS | Accept and document; no switch | Recommendation |
| D13 | CSP shape | 1 self scripts plus unsafe-inline styles, 2 autoCsp, 3 nonce | 1, with `inlineCritical: false` | Recommendation |
| D14 | New client dependencies | `@angular/router` yes/no; `@angular/forms` yes/no | Router yes, forms no | Recommendation |
| D15 | Client tests | no runner (manual script), or add a runner (new devDependencies) | No new runner in Module 3; manual browser script plus CI typecheck, lint, build | Recommendation |
| D16 | Production migration delivery | section 11.3 options A to E | Not gating Module 3; decide before the Milestone 4 deploy; default proposal D, reconsider A or B; E rejected | Recommendation |
| D17 | `Session(userId)` index | add now, or later | Not now, so no schema change | Recommendation |
| D18 | Small items: `Cache-Control: no-store` on `/api`; optional CI image smoke step | include or not | Include the header; the CI step only with a named approval | Recommendation |
| D19 | PR granularity | one PR for the module, or one per slice | One PR (as Modules 1 and 2) | Recommendation |
| D20 | Argon2 load from uncounted successful logins | accept per `SPEC.md`, or add a separate limiter or concurrency cap | Accept for now; measure in Milestone 4 and revisit | Recommendation |

Not decided here and not decidable by the agent: any change to `SPEC.md`, the CI workflow, the Dockerfile, `render.yaml`, new dependencies, and the register field set (D5).

## 16. Doc delta, learning resources and plain-language summary

**Doc delta.** One new file (this document). No other file was changed. `SPEC.md`, `M1-verification.md`, the Module 2 plan and all rules are untouched.

**Plain-language summary.** Module 3 makes sign-in real. The server gets one consistent error format, then register, login, logout and "who am I" routes backed by database sessions in an `HttpOnly` cookie, with Origin and header checks and rate limits. Login uses the existing password helper, accepts any valid Argon2 hash (it does not reuse the demo seed's strict format check), and turns any hash failure into the same generic `401`. The browser gets Login, Register and a protected Dashboard shell. The Docker image gains the Angular build and a CSP. Local development uses `localhost` only, through an Angular dev proxy. Production migrations are a separate owner decision that does not block this module.

**Alternatives rejected:** running migrations at app start (races, missing tooling); CSRF tokens (redundant with the spec's layers); gating login on `isLockedFormatHash` (locks out valid legacy accounts); a `Session(userId)` index now (no query needs it yet); an environment switch to drop `Secure` in production (weakens production for local convenience).

**Learning resources** (for the owner to read; not verified here): MDN on `Set-Cookie` and the `__Host-` prefix, MDN on `SameSite` and "same-site versus same-origin", OWASP Cheat Sheets on Session Management, CSRF Prevention and Password Storage, the Prisma Migrate "deploy to production" guide, the Angular guides on `HttpClient` interceptors and on Content Security Policy, and the `express-rate-limit` configuration reference.
