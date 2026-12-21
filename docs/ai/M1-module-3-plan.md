# Milestone 1, Module 3 plan: Authentication and Authenticated Application Shell

Status: **PLAN ONLY (revision 2).** No `src/` code, test, schema, migration, workflow, Dockerfile, dependency, `SPEC.md` or `M1-verification.md` change is authorized by this document. Implementation needs a separate owner approval that names this revision and its commit hash, and that names every workflow or Dockerfile change it covers.

Revision 2 responds to two independent reviews of revision 1. The finding-by-finding disposition is section 17. Findings that were confirmed against the checkout or library source are fixed in the sections cited there. Findings that conflict with an owner-locked contract are answered with evidence and left as owner decisions.

Branch: `feat/m1-module-3-auth-shell`, created by the owner from `develop` at `a4ce2a6` and pushed with upstream tracking (the checkout was on `develop` when revision 1 was first written). Implementation must never happen on `develop` (see `.cursor/rules/branch-workflow.mdc`).

**Gates still open:**

1. Owner review and approval of this plan, including the decisions in section 15.
2. The implementation approval that names the approved revision and commit hash.
3. Separate approval for any change to `.github/workflows/ci.yml`, `Dockerfile`, `docker-compose.yml`, `render.yaml`, `client/package.json` (new dependency) or `angular.json`.

## 1. Purpose, classification and scope

**Classification: non-trivial.** It adds endpoints, a cross-cutting error contract, cookie and session handling, security headers, a client router and a Docker client build.

**Purpose.** Deliver `SPEC.md` Module 3 (line 130 onward): `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`; password policy; server-side sessions; cookie, Origin, `X-Formline-Request` and rate-limit protections; Login and Register pages; **Use Demo Account** prefill; protected `/dashboard` shell with Logout; Angular production build in the image; production CSP.

**In scope**

- One API error envelope, applied to every non-2xx response produced by application routes, middleware and the error handler (decided before any auth route). **One exception:** the `503` body of `GET /api/health` keeps its existing `{ "status": "error", "database": "down" }` shape (infrastructure probe; `app.ts:54-62`, asserted by `app.test.ts`). Section 4.3 and test F6 state the same rule.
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
| Revision 1 was written with the checkout on `develop`. Local `develop` and `origin/develop` both pointed at `a4ce2a6fd6cab041259ebc112efc20ca6e74f47a` (the expected Module 2 squash commit `a4ce2a6`) | `.git/HEAD` (then `ref: refs/heads/develop`), `.git/refs/heads/develop`, `.git/refs/remotes/origin/develop` |
| When revision 2 was written, `.git/HEAD` was `ref: refs/heads/feat/m1-module-3-auth-shell`; `origin/feat/m1-module-3-auth-shell` pointed at `a4ce2a6fd6cab041259ebc112efc20ca6e74f47a` and the local branch ref pointed at `1c03c9994f88423b4a3e984d6f8ae801faaf9e40` (the owner has a local commit not yet pushed, or the push reported below predates it; the owner reads this with `git log`) | `.git/HEAD`, `.git/refs/heads/feat/m1-module-3-auth-shell`, `.git/refs/remotes/origin/feat/m1-module-3-auth-shell` |
| The owner's push recorded by the terminal: `last_command: git push --set-upstream origin feat/m1-module-3-auth-shell`, `last_exit_code: 0`, output `* [new branch] feat/m1-module-3-auth-shell -> feat/m1-module-3-auth-shell`. The on-screen line shows `originfeat/...` without a space; the recorded command metadata has the space, so the missing space is a display artifact, not a different command | `terminals/1.txt` (metadata and lines 7-42) |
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
| `errorHandler` trusts **any** thrown object's `status` or `statusCode` in 400..499 and turns it into a client error (unknown 4xx become `REQUEST_ERROR`); it logs only method, path and error class for the rest | `server/src/error-handler.ts:10-20` (`clientErrorStatus`), `:31-34`, `:36-40` |
| `body-parser` marks its parse errors with a `type` property (the JSON parse failure is created with `createError(400, err, { type: err.type \|\| 'entity.parse.failed' })`) | `server/node_modules/body-parser/lib/read.js:195-199` |
| Existing tests assert those exact placeholder bodies (404 `{error:"NOT_FOUND"}`, 400 `{error:"BAD_REQUEST"}`, 413 `{error:"PAYLOAD_TOO_LARGE"}`, 500 `{error:"INTERNAL_ERROR"}`) | `server/src/app.test.ts:92`, `:154`, `:163`, `:175` |
| `GET /api/health` returns `{status, database}` (200 or 503), not an error envelope | `server/src/app.ts:54-62` (route starts at `:54`) |
| Env: `CLIENT_ORIGIN` default `http://localhost:4200`; `TRUST_PROXY_HOPS` default `1` in production, `false` otherwise; `NODE_ENV` in `development`/`test`/`production` | `server/src/env.ts:12-21` |
| Dependencies already declared, exact pins: `cookie-parser 1.4.7`, `cors 2.8.6`, `express 5.3.0`, `express-rate-limit 8.7.6`, `helmet 9.0.0`, `zod 4.6.7`, `argon2 0.45.3` | `server/package.json:22-31` |
| `express-rate-limit@8.7.6` exposes `skipSuccessfulRequests` ("skip all requests that have a status code less than 400"), `requestWasSuccessful`, `keyGenerator`, `handler`, `retryAfter`, `passOnStoreError`, `validate` | `server/node_modules/express-rate-limit/dist/index.d.ts` (lines around 395-500) |
| The limiter **increments the key when the request arrives** and, with `skipSuccessfulRequests`, **decrements it after the response finishes if the status is below 400**. Requests still in flight therefore count against the limit | `server/node_modules/express-rate-limit/dist/index.cjs:948` (`store.increment`), `:845` (`requestWasSuccessful`), `:1081-1089` (decrement on success) |
| A custom `keyGenerator` that uses `req.ip` should wrap it in the exported `ipKeyGenerator(ip, ipv6Subnet?)`, which returns the address for IPv4 and a CIDR subnet for IPv6 (default subnet 56 for the built-in generator) | `server/node_modules/express-rate-limit/dist/index.d.ts:536-550`, `:433-446`; `index.cjs:847` |
| Vitest runs files sequentially (`fileParallelism: false`); `readTestEnv()` forces `NODE_ENV: "test"` and requires the guarded `formline_test` URL | `server/vitest.config.ts:5-6`; `server/src/testing/test-database.ts:44-51` |
| `runSeed(prisma, options)` returns an object containing `passwordReplaced: boolean` | `server/src/seed/run-seed.ts:23`, `:56` |

### 2.4 Schema (no change proposed)

| Fact | Source |
| --- | --- |
| `User`: `id` (uuid v7 default), `email` `@unique`, `name` (required), `passwordHash`, `createdAt`. Email normalization is application-level (the column is plain text) | `server/prisma/schema.prisma:29-37`; `SPEC.md` section 4 |
| `Session`: `id` (uuid v7 default), `userId` (FK, cascade), `tokenHash` `@unique`, `createdAt` (default), `lastSeenAt` and `expiresAt` **with no default** (the route must supply both), relation to `User` | `server/prisma/schema.prisma:39-47` |
| The only indexes are the six primary keys and six unique indexes (`User_email_key`, `Session_tokenHash_key`, `FormSlug_slug_key`, `Form_formSlugId_key`, `FormField_formId_seedKey_key`, `Submission_formId_seedKey_key`). No `Session(userId)` index | `server/prisma/migrations/20261219120000_init/migration.sql:18,30,39,54,69,81` (primary keys) and `:85-100` (unique indexes), read in revision 2 |

### 2.5 Client

| Fact | Source |
| --- | --- |
| Dependencies: `@angular/common`, `compiler`, `core`, `platform-browser` at `22.3.4`, `rxjs 7.8.2`, `tslib 2.9.1`. **No `@angular/router`, no `@angular/forms`.** No test runner (`npm test` is an echo) | `client/package.json:11-20`, `:9` |
| `appConfig` provides only `provideBrowserGlobalErrorListeners()`. No router, no HttpClient. The one template is a placeholder: "Platform scaffold. Authentication lands in a later module." | `client/src/app/app.config.ts`, `client/src/app/app.html` |
| `angular.json`: builder `@angular/build:application`, `outputPath` `dist/formline`, `serve` has no `proxyConfig`, no `security`/`autoCsp` option set | `client/angular.json:11-44` |
| `@angular/build` schema has `autoCsp` (default `false`, described as experimental/preview) and `optimization.styles.inlineCritical` (default `true`) | `client/node_modules/@angular/build/src/builders/application/schema.json:63-65`, `:243-246` |
| `@angular/build` ships a `unit-test` builder. Its `vitest` peer is optional (`^4.0.8 \|\| ^5.0.0`). The Vitest runner uses `happy-dom` if installed, otherwise `jsdom`. Neither `vitest` nor a DOM library is installed in `client/` today | `client/node_modules/@angular/build/builders.json:33-35`; `package.json:76`, `:118-120`; `src/builders/unit-test/schema.json:27-28`; `client/package.json` |

### 2.6 Docker, Compose, CI, Render

| Fact | Source |
| --- | --- |
| Image is server-only: build stage `npm ci`, `prisma generate`, `npm run build`, `npm prune --omit=dev`. No client stage. Runtime copies `node_modules`, `dist`, `prisma/`, `prisma7.config.ts`; `USER node`; `CMD node dist/src/index.js`. No migrate step | `Dockerfile:3-16`, `:25-43` |
| Dockerfile comment: Prisma CLI is in the image only through an optional peer dependency; `prisma migrate status` was observed failing there (no OpenSSL, non-root cannot write engine files) | `Dockerfile:28-32`; `SPEC.md` section 2 |
| Compose runs the app as `NODE_ENV=production` on `127.0.0.1:3000` with `CLIENT_ORIGIN=http://localhost:4200` and `TRUST_PROXY_HOPS=false`. **The browser origin of that stack is `http://localhost:3000`, not `4200`**, so under D10 (Origin compared to `CLIENT_ORIGIN`) a browser login against Compose would get `403` until Compose sets `CLIENT_ORIGIN=http://localhost:3000`. Today `CLIENT_ORIGIN` is unused in production because CORS is not mounted there (`app.ts:44-52`) | `docker-compose.yml` `app.environment`, `ports`; `server/src/app.ts:44-52` |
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
| Render database backup availability on the free plan; `prisma migrate deploy` advisory-lock timeout and failed-migration behavior in 7.10.1 (a reviewer cited a 10-second advisory-lock timeout; not checked here) | Render and Prisma documentation, checked by the owner before the Milestone 4 decision |
| Argon2 worker concurrency and memory under many simultaneous successful logins from many IPs (memory and latency on a small instance) | Measured in Milestone 4 on the deploy host (`SPEC.md` line 288 says "benchmark on the deploy host"); acceptance threshold is owner decision D20 |
| Whether Prisma 7.10.1 runs the nested create `user.create({ data: { ..., sessions: { create: ... } } })` as one transaction (Prisma documents nested writes as atomic; not observed here) | Slice 2 test A10: a test-only trigger makes the `Session` insert fail and no `User` row remains |

**Verified in revision 2 from external documentation** (fetched 2026-12-21, not from memory):

| Claim | Source |
| --- | --- |
| "The pre-deploy command is available for paid web services, private services, and background workers." The `plan: free` web service in `render.yaml` therefore cannot use Render's pre-deploy command | `https://render.com/docs/deploys`, section "Pre-deploy command" |
| Prisma: "`migrate deploy` should be part of an automated CI/CD pipeline, and we do not generally recommend running this command locally to deploy changes to a production database (for example, by temporarily changing the `DATABASE_URL` environment variable). It is not generally considered good practice to store the production database URL locally." The guide includes a GitHub Actions example that runs `npx prisma migrate deploy` with `DATABASE_URL` from a repository secret | `https://www.prisma.io/docs/orm/prisma-client/deployment/deploy-database-changes-with-prisma-migrate` |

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
10. **`SPEC.md` "Successful logins do not count" against the rate limit.** Revision 1 said this allows unlimited concurrent Argon2 work. The library source shows the limiter counts a request on arrival and refunds it only after a successful response (2.3), so concurrent in-flight logins from one IP are capped at the limit. What stays uncapped is **sequential** successful logins from one IP (bounded by Argon2 latency) and concurrent logins from **many IPs**. See D20.
11. **Compose and Render do not set the production Origin.** Compose's `CLIENT_ORIGIN` is `http://localhost:4200` while the stack is served on `:3000`; `render.yaml` sets none (2.6). Under D10 both need an explicit value in the same slice as the production fail-fast (slice 4, section 13.1).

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
- A single `ApiError` class (code, status, optional details) and one `sendError` path produce every error body: thrown errors, the 404 fallback, the Origin guard, the rate-limit handler, and Zod failures.
- **Strict classification (replaces the current "trust any 4xx status" behavior, `error-handler.ts:10-20`).** The error handler recognizes exactly three families and turns everything else into the safe `500 INTERNAL_ERROR`:
  1. `ApiError` instances thrown by Formline code: public status and code come from the instance.
  2. A closed allowlist of known body-parser and Express framework errors, identified by their `type` string (for example `entity.too.large` becomes `413 PAYLOAD_TOO_LARGE`; `entity.parse.failed` becomes `400 BAD_REQUEST`) and by `URIError` from malformed percent-encoding, which becomes `400 BAD_REQUEST`. The exact `type` strings are confirmed against the installed `body-parser` and `raw-body` in slice 1 (`read.js:195-199` shows `entity.parse.failed`); any `type` not on the allowlist is treated as unexpected.
  3. `ZodError`, converted to `400 VALIDATION_FAILED` by the route code that parsed the input (not by the global handler guessing).
  An arbitrary object or `Error` carrying a `status` or `statusCode` (for example `{ status: 418 }` from a library or a bug) is **not** trusted: it is a `500`. This removes the existing `REQUEST_ERROR` fallback. Test F5 pins it.
- `GET /api/health` is the one exemption (infrastructure probe). Its `503` body stays `{ "status": "error", "database": "down" }`, exactly as `app.ts:54-62` and `app.test.ts` assert today. Every other non-2xx response uses the envelope. Test F6 asserts both halves.

### 4.4 Code and status table

This table is the Module 3 contract. Statuses are from `SPEC.md` "Module 3 failure statuses" (line 335 onward). Codes are the recommendation.

| Situation | Status | `error.code` |
| --- | --- | --- |
| Protected route without a valid session (missing, invalid, expired, idle) | 401 | `UNAUTHENTICATED` |
| Login: unknown email, wrong password, unverifiable stored hash, `verify` throwing | 401 | `INVALID_CREDENTIALS` (identical for all four) |
| Missing, `null` or foreign `Origin` on a state-changing request | 403 | `ORIGIN_NOT_ALLOWED` |
| Missing `X-Formline-Request: 1` on a state-changing API request | 403 | `CLIENT_HEADER_REQUIRED` |
| Owner delete/unpublish of a canonical form (**Milestone 2 route; not producible in Module 3**, listed only so the code namespace and name are reserved) | 403 | `CANONICAL_FORM_PROTECTED` (name fixed by `SPEC.md`) |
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
3. `hashPassword` (imported from `server/src/password.ts`). Hashing runs **outside** any database transaction. The session token and its SHA-256 hash are also generated here, before any write.
4. **One atomic write for the user and the first session.** Use a single Prisma nested create, `user.create({ data: { ..., sessions: { create: { tokenHash, lastSeenAt, expiresAt } } } })`, which Prisma runs as one transaction (to be confirmed by test A10, 2.7). Either both rows exist or neither does, so a failure while creating the session cannot leave a registered account that returns `409` on retry. The `Set-Cookie` header is sent only after the write has committed.
5. Duplicate email is decided by the unique constraint, not by a prior read, so two concurrent registrations cannot both succeed; a `P2002` on `email` returns `409 EMAIL_ALREADY_REGISTERED`. Any other database error is `500` and leaves no row.
6. Respond `201` with `{ "user": { "id", "email", "name" } }`. Registration authenticates the new user: this is already required by the Module 3 verification row "Register: Valid 15+ character password creates a user and session cookie" (`M1-verification.md`), so it is not an open decision.
7. Whether the reserved demo email returns `409` even when no demo row exists is D7.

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

Recommendation: compute the dummy hash **once, at process start, before the server accepts traffic**, with `hashPassword(<random UUID>)`, and pass the finished string into the app through the existing options object (the `AppOptions` pattern, `app.ts:10-12`). `src/index.ts` awaits it before `app.listen`; tests compute it once in `beforeAll`.

Why not lazy (revision 1): a lazily memoized promise adds the hashing cost to the first unknown-email request (a timing difference), and a promise that rejects once stays rejected, so unknown emails could return `500` while known emails return `401` until restart. Startup computation fails **loudly and once**: if hashing is broken the process does not start, instead of failing per request. A failure to build the dummy is an infrastructure failure and is never converted into `401`. The route handler contains no hashing code for the dummy, only a read of the precomputed string.

The dummy uses the current locked parameters, so an unknown email costs the same Argon2 work as a verify against a locked-format stored hash. A hard-coded literal is the alternative; it needs no startup work but must be regenerated whenever the parameters change.

### 5.5 Timing

This is a **best-effort** policy. It does not claim equal work for every possible stored hash, and no test asserts wall-clock timing (that would be flaky and would prove nothing about other machines).

What the design does equalize:

- Unknown email versus an existing account whose stored hash is **locked format** (every account the application itself creates): both run exactly one Argon2 verify at the locked parameters. Wrong password and correct password are the same work for a given account.
- Requests that fail validation (`400`) are fast by design and are independent of account existence.

What it does **not** equalize, stated plainly (revision 1 overstated this):

- A valid legacy hash with other parameters (for example `m=4096`) takes a different time from the locked parameters. Such accounts do not exist today (6.1); if they appear, the difference is a property of that account, and equalizing it would need the stored parameters, which is more machinery than the risk justifies.
- A malformed stored hash for which `argon2.verify` **returns `false`** quickly (for example wrong-length parts, `M1-module-2-plan.md` second matrix) and one for which it **throws** both skip most of the Argon2 work.
- Remaining database read-time jitter.

Option (D4): after a **throw**, run one dummy verify (itself wrapped, result ignored) before responding. It narrows the visible gap for the throwing shapes only; it does not cover the quick-`false` shapes or legacy parameters, and the plan does not add a rule for them. Malformed or legacy rows cannot be produced through the application's own register path; they can only come from out-of-band data edits. Recommendation: include the post-throw dummy verify (a few lines, one call-count test B6) and document the limits above, or omit it and accept the same limits. No random jitter or sleeps are proposed.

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

One acknowledged ambiguity: a `throw` from `verify` on a well-formed hash could in principle be a native or resource failure (for example out of memory), not a credential failure.

**Disposition of the review finding that "every exception becomes 401 is too broad".** The plan keeps "any throw from `verifyPassword` becomes the generic `401`" because it is an existing owner-locked contract, not a Cursor invention:

- `M1-verification.md` carry-forward, "Module 3, malformed stored hash": login "must wrap the verify call so that any throw, including on a malformed stored hash or an unexpected throw on a well-formed one (a sampled `false` is not a proof), yields the generic `401`, never a `500`, and is logged without the hash or the password".
- `M1-module-2-plan.md` line 118: "Malformed-hash exceptions at login must become the generic `401`, never a `500`."
- The observed behavior of the installed library is that **malformed stored encodings make `argon2.verify` throw several different `TypeError` messages or a plain `Error`**, or return `false` (`M1-module-2-plan.md` lines 79-107). A narrower classification would have to key on those unstable native messages, which the Module 2 plan rejected (line 107: "No test pins any of those messages").

What the plan adds so a real operational failure is not invisible: the redacted log line `Login verification failed: <ErrorClass>` (no hash, no password, no message), plus a test (B5) that a **database** failure is a `500`, not a `401`. Only `verifyPassword` is inside the catch.

If the owner wants a different split (for example "throws on a structurally malformed hash are `401`; a throw on a locked-format hash is `500`"), that is a change to the carry-forward contract and needs an explicit owner decision (D4, second half). It would use `isLockedFormatHash` only **after** a throw, to classify the failure, never to decide whether to call `verifyPassword`. It is not the recommendation: it would turn a native fault on a locked-format hash into a `500` that distinguishes that account from an unknown email.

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

### 6.6 Compatibility boundary: parameters and variants, not normalization

The shared helper NFC-normalizes the password before verifying (`password.ts:30-32`), and `SPEC.md` line 282 locks that rule: "Normalize with Unicode NFC before length check, blocklist check, hashing, and verification". The legacy compatibility this plan promises is therefore **across Argon2 parameters and variants (`argon2i`, `argon2d`, other `m`/`t`/`p`) for hashes that were created from NFC input**.

A historical hash created from an **unnormalized** (for example decomposed) password does not verify after NFC normalization, and login returns the generic `401`. This case cannot arise from this repository's own writers, because both `hashPassword` callers normalize. The plan does **not** add a fallback that tries the unnormalized form: that would change the shared Module 2 helper, which this module imports and must not change without owner authorization. Test B10 documents the boundary so nobody mistakes it for a bug. If the owner ever imports external hashes, that is a separate decision.

### 6.7 Tests that protect this section (13)

Login succeeds for a valid `m=4096` hash, an `argon2i` hash and an `argon2d` hash of a known password (generated in the test), and for the locked format. Login returns the byte-identical `401` for each malformed shape that makes `verify` throw and each that returns `false`. A source check proves the login code path does not import `isLockedFormatHash`. Test B10 asserts the 6.6 boundary.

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
4. Expired when `now >= expiresAt` (absolute) or `now - lastSeenAt >= 24h` (idle): delete the row with a **conditional** `deleteMany({ where: { id, lastSeenAt: <the lastSeenAt value this request read>, expiresAt: <the expiresAt value this request read> } })`, clear the cookie, `401` (`SPEC.md` line 300). `deleteMany` does not throw when the row is already gone. The conditions on the observed values mean a request holding a **stale read** cannot delete a session that a concurrent request has just renewed: if another request advanced `lastSeenAt` in between, the delete matches zero rows, the session survives, and this one request still answers `401` (it was genuinely at the idle boundary when it read). `expiresAt` is never extended, so the absolute case cannot race this way; the same conditional delete is used for both so there is one code path.
5. Otherwise, if `lastSeenAt` is older than 5 minutes, `updateMany({ where: { id, lastSeenAt: { lt: now - 5min }, expiresAt: { gt: now } }, data: { lastSeenAt: now } })` (a conditional update, so concurrent requests do not all write and an already-expired row is never renewed). Idle timeout is 24 hours and never extends past `expiresAt`.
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
- **Expected origin (D10).** `SPEC.md` does not define it. Options: (1) compare `Origin` to the request's own origin derived from `Host` and the proxy-aware scheme (no configuration, depends on `trust proxy` correctness); (2) a new required env var; (3) reuse `CLIENT_ORIGIN` as the single allowed origin in every environment, and make production **fail fast at startup** unless `CLIENT_ORIGIN` is explicitly set. Recommendation: option 3. It adds no variable, is deterministic, and is testable. It requires setting `CLIENT_ORIGIN` for Compose (`http://localhost:3000`, because Compose serves the app on `:3000` and today sets `http://localhost:4200`, 2.6) and for Render (the service's HTTPS URL, known only after the service exists). **Sequencing:** the production fail-fast in `env.ts`, the Compose change and the `render.yaml` change land together in slice 4 (13.1), so production can never be configured to require a variable that no config sets. Slice 1 compares against `CLIENT_ORIGIN` with the existing default and does not add the fail-fast. The trade-off is that a custom domain later needs an env change.
- The comparison is exact string equality against the normalized allowed origin (`new URL(x).origin`).

### 9.2 Rate limits (`SPEC.md` lines 321-327), memory store

| Limit | Key | Counts | Window and cap | Response |
| --- | --- | --- | --- | --- |
| Login, per IP | `ipKeyGenerator(req.ip)` | responses with status >= 400 (400, 401, 413) | 10 per 15 min | `429 RATE_LIMITED` |
| Login, per pair | `` `${ipKeyGenerator(req.ip)}\|${normalizedEmail}` ``; applied after validation so the key uses the normalized value | failures only (401) | 10 per 15 min | `429 RATE_LIMITED` |
| Register, per IP | `ipKeyGenerator(req.ip)` | all attempts | 5 per hour | `429 RATE_LIMITED` |

Notes:

- **IPv6 keys.** Any custom `keyGenerator` must wrap `req.ip` in `ipKeyGenerator` (exported by `express-rate-limit@8.7.6`, `index.d.ts:536-550`), so one IPv6 client cannot rotate addresses inside its subnet to dodge the limit. The built-in generator already does this with a default `ipv6Subnet` of 56 (`index.d.ts:433-446`). `req.ip` can be `undefined` in the types; the key generator handles that explicitly instead of casting.
- The pair key is built from the **submitted** email, whether or not the account exists, so a `429` reveals nothing about account existence.
- Limiters are constructed inside `createApp` (not at module level) so each test app has fresh counters.
- **Test-only thresholds.** `createApp` takes the limiter limits through its options object, defaulting to the `SPEC.md` values. This is the only way to observe the pair limiter separately, because at the specified equal thresholds the IP limiter and the pair limiter trip on the same request (`SPEC.md` line 323: the pair throttle "does not add a separate blocking threshold under those equal numbers"). Test C2 sets the IP limit high and the pair limit low; a second test, C2b, runs at the spec values and asserts only what is actually observable there (see 13.2).
- A `Retry-After` header is added on `429`; the `RateLimit-*` header set is a small decision for the implementer to confirm against `express-rate-limit@8.7.6` types (`retryAfter`, `handler` exist, 2.3).
- `SPEC.md` already records that with equal thresholds the pair limit adds no separate blocking threshold for one IP and one email; this plan does not alter that.
- `trust proxy` is `1` in production (`env.ts:20`); the live client-IP behavior is verified in Milestone 4, as `SPEC.md` already says.
- **Single instance only.** Counters live in process memory (`SPEC.md` line 327: "This matches one container. A restart clears counters"). With more than one replica each replica would count separately, so the effective limit would multiply. This is accepted for the one-container MVP and must be revisited with a shared store before any horizontal scaling.
- **What "successful logins do not count" does and does not allow** (library behavior, 2.3): the limiter increments on arrival and refunds after a successful response finishes, so requests **in flight** count. With a limit of 10, an IP can have at most about 10 concurrent login requests before the 11th gets `429`. It does **not** cap sequential successful logins from one IP (each is refunded; throughput is bounded by Argon2 latency), nor concurrent logins from many IPs. That residual exposure is D20.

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
- **Successful registration flow (one path).** The `201` response already carries the user and sets the session cookie (5.2). The Register page hands that user to `AuthService` (`user` becomes the returned object), then navigates to `/dashboard`. It does **not** call `GET /api/auth/me` afterwards, so there is one source of truth and no extra round trip. Login success follows the same hand-off: set `user` from the `200` body, then navigate to `/dashboard`. A hard refresh on `/dashboard` is then covered by the app initializer (`/me`). Test I2 walks this journey in a real browser.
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
| A. Platform pre-deploy command (Render) in `render.yaml` | Before each new version starts | Yes, one command per deploy | Runs from the same image, so migrations and client match | A failing command blocks the deploy | **Not available on the current plan.** Render: "The pre-deploy command is available for paid web services, private services, and background workers" (2.7), and `render.yaml` sets `plan: free`. Usable only after a paid plan; would also need the image fixed first (OpenSSL, writable engine path) |
| B. Separate `migrate` image stage or job | Before deploy, by the owner or pipeline | Yes if triggered once | Built from the same commit, with a full Prisma CLI | Pipeline or owner sees the failure before deploy | Clean, adds a Dockerfile target and a trigger |
| C. CI/CD deploy job runs `migrate deploy` with a production secret | After merge, before triggering the deploy | Yes | Checkout commit equals the deployed commit | Job fails, deploy not triggered | **The pattern Prisma's own guide describes** (GitHub Actions example with `DATABASE_URL` from a secret, 2.7). Needs the production connection string stored as a protected secret and a database reachable from the runner; adds a workflow file (separate approval) |
| D. Owner runs `prisma migrate deploy` from a workstation | Before the deploy, manually | Yes | Owner must run it from the deployed commit | Owner sees the error and stops | Prisma "do[es] not generally recommend" this (temporary `DATABASE_URL`, production URL stored locally; 2.7). Simplest and fits "owner owns migrations" (`SPEC.md` line 10), so it stays available as an **explicit owner choice**, not a default |
| E. Run inside the app start command | Every start of every instance | **No** (every replica and restart) | Tooling must exist in the runtime image | A failure crash-loops the app | **Rejected**: races across instances and overlapping deploys, requires DDL privileges at runtime, and the image is not a migration runner |

### 11.4 Recommendation (not an approved decision, D16)

Decide before the Milestone 4 deploy slice. **Revision 2 changes the recommendation** (revision 1 proposed D as the default) because two facts are now verified (2.7): option A is unavailable on the free Render plan, and Prisma recommends running `migrate deploy` from CI/CD, not from a workstation with a production URL.

Recommended: **a controlled pipeline step, option C** (a protected GitHub Actions job or environment that holds the production `DATABASE_URL` as a secret and runs `prisma migrate deploy` from the same commit before the deploy is triggered), with **B** as the alternative if the owner does not want a production credential in GitHub. **D stays available** if the owner explicitly accepts running it manually, in which case the owner supplies the URL inline for one command and never stores it. Either automated option still needs: a database reachable from outside Render (to be checked for the managed database on the current plan, unverified) and a separate approval for any workflow file. Milestone 4 also wants a seed on deploy, which should reuse the same mechanism (`SPEC.md` Milestone 4: "Run seed safely on startup or via deploy release command"). Because Render's free plan is positioned for testing and hobby use (a reviewer-cited statement, not verified here), the owner should decide in Milestone 4 whether the live demo stays on the free plan. In every option:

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
| Enumeration through timing | Best effort (5.5): unknown email and locked-format accounts do equal Argon2 work; dummy computed at startup, not on first request; optional dummy verify after a throw (D4) | Legacy-parameter hashes, quick-`false` malformed hashes and database read jitter are **not** equalized |
| Session theft by script | `HttpOnly`; no token in storage or bodies; CSP with `script-src 'self'` | XSS in an allowed script |
| CSRF / login CSRF | Section 7.5 layers | Same-site cross-origin on `localhost` in development |
| Session fixation | New random token on every login, incoming session deleted | None identified |
| Stale session after demo hash replace | Seed deletes sessions in the same transaction (Module 2) plus the 8.6 test | None identified |
| Oversized or hostile input | 100kb auth body, email 254, password 128 code points, `400` before hashing | Hash work for allowed inputs |
| Successful logins running Argon2 (public demo password) | `SPEC.md` says successful logins do not count. The limiter still counts requests **in flight** (2.3), so one IP is capped at about 10 concurrent login requests; native hashing is asynchronous | Sequential successful logins from one IP, and concurrent logins from many IPs, are not capped. Memory and latency under that load are **unmeasured**; D20 |
| Registered user without a session after a partial failure | One atomic write for user and first session (5.2); test A10 | None identified |
| Renewed session deleted by a stale concurrent read | Conditional delete on the observed `lastSeenAt` and `expiresAt` (8.2); test D11 | A request at the exact idle boundary can still get one `401` |
| Unknown 4xx from a library or bug exposed as a client error | Error handler trusts only `ApiError`, an allowlist of known parser errors and `URIError` (4.3); test F5 | None identified |
| Demo email squatting before the first seed | D7 (reserve the demo email at register) | Without D7 a visitor could register `demo@formline.app` on an unseeded database; the next seed would then take over that row |
| Log leakage | Redacted error handler; tests that capture all console output while a distinctive password, cookie and token are used and assert none appears | Third-party library logging is assumed quiet; the test covers what runs |
| Information in errors | Section 4 envelope; stack, SQL and hash checks | None identified |

Argon2 hashing runs through the library's asynchronous native path. No claim is made here about how many concurrent verifications a small instance tolerates; that is measured in Milestone 4 on the deploy host (`SPEC.md` line 288: "then benchmark on the deploy host"). D20 asks the owner to set the acceptance threshold for that benchmark and to say whether a concurrency cap on password verification is wanted.

## 13. Implementation slices, acceptance criteria and tests

The slices are reviewed in this order. Whether they land as one PR or several is D19 (Module 1 and 2 used one PR per module).

### 13.1 Slices

**Slice 1: error envelope and request guards**

- Behavior: envelope (section 4); 404 fallback and `errorHandler` rewritten; Origin and header guards; auth-scoped JSON body limit; `Cache-Control: no-store` on `/api`.
- Likely files (existing): `server/src/error-handler.ts`, `server/src/app.ts`, `server/src/app.test.ts`. `server/src/env.ts` is **not** changed in this slice: the production fail-fast for `CLIENT_ORIGIN` moves to slice 4 together with the Compose and Render values (D10, 9.1). New files are named in the slice review; the repository has no existing `routes/` or `middleware/` directory (`server/src` is flat apart from `seed/` and `testing/`), so the layout is an implementation-slice decision the owner reviews.
- Dependencies: none. No new package.
- Tests: section 13.2, groups E and G.

**Slice 2: auth core**

- Behavior: session helpers (token, hash, create, resolve, conditional delete); `requireAuth`; register (atomic user and session), login, logout, me; password rules and blocklist; rate limiters with `ipKeyGenerator` and options-injected thresholds; dummy hash computed at startup and passed in through the options object (`src/index.ts` awaits it before `listen`).
- Likely files: new auth modules and tests under `server/src`, `server/src/app.ts` (mounting), `server/src/index.ts` (startup dummy hash), a blocklist data file (D6). No schema change.
- Dependencies: slice 1; `password.ts` unchanged.
- Tests: groups A to D, F, H.

**Slice 3: client shell**

- Behavior: section 10; dev proxy (D11).
- Likely files: `client/src/app/*` (new pages, services, interceptor, guards, routes), `client/src/app/app.config.ts`, `client/src/app/app.html`, `client/angular.json` (proxy, and the `test` target if D15 adds a runner), `client/package.json` and lockfile (router, D14; test runner devDependencies, D15).
- Dependencies: slice 2 contract.
- Tests: group I (see D15).

**Slice 4: image, static serving, CSP**

- Behavior: Docker client stage and copy; `express.static` with SPA fallback; production CSP; **the D10 production origin configuration, all in this one slice**: the `env.ts` fail-fast (production refuses to start without an explicit `CLIENT_ORIGIN`), `docker-compose.yml` `CLIENT_ORIGIN=http://localhost:3000` (it is `http://localhost:4200` today, 2.6) and the `render.yaml` value. Landing them together means production is never configured to require a variable that no config provides.
- Likely files: `Dockerfile`, `server/src/app.ts` (options for the static directory), `server/src/env.ts`, `docker-compose.yml`, `render.yaml`, optionally `.github/workflows/ci.yml` (smoke step, D18).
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
| A10 | **Atomic registration.** A test-only trigger on `Session` (created inside the test, dropped after, as the seed rollback tests do in `seed-rollback.test.ts`) raises on insert. Register returns `500 INTERNAL_ERROR`, **no `Set-Cookie`**, and neither the `User` row nor a `Session` row exists; a retry after dropping the trigger returns `201`, not `409` |

**B. Login**

| ID | Assertion |
| --- | --- |
| B1 | Correct credentials: `200`, new `Session` row, cookie set, body has `user` and no hash |
| B2 | Unknown email, wrong password, corrupt stored hash (each shape that makes `verify` throw), stored hash for which `verify` returns `false`: all return status `401`, byte-identical body `INVALID_CREDENTIALS`, the same header names (ignoring `Date`), and no `Set-Cookie` |
| B3 | Valid legacy hashes (`m=4096`, `argon2i`, `argon2d`, generated in the test with `argon2` directly) of a known password: login `200` (D3) |
| B4 | Source check: the new login code does not import `isLockedFormatHash` and does not import `argon2` directly |
| B5 | A stub that makes the user lookup throw returns `500 INTERNAL_ERROR`, not `401`; a stub that makes the session insert throw returns `500` |
| B6 | **Call counts, not wall-clock time.** A spy on the password module shows exactly one `verifyPassword` call for an unknown email (the dummy verify against the **precomputed** dummy hash, with no `hashPassword` call during the request) and, when `verifyPassword` throws on a stored hash, a second dummy call if D4 is approved. No test asserts response timing |
| B6b | **Dummy hash failure is not a credential failure.** If the dummy hash cannot be produced at startup (stub `hashPassword` to reject), app construction or startup rejects loudly; a request path never reaches a state where unknown emails return `500` and known emails `401` |
| B7 | Two logins create two distinct tokens and two rows; a login with an incoming valid cookie deletes the old row (if the 5.3 step 7 recommendation is approved) |
| B8 | Login with a 129-code-point password returns `400`, independent of account existence; a short password for an existing account is not rejected for length (no login minimum) |
| B9 | Emitted log lines (all of `console.log/info/warn/error`) never contain the submitted password, the cookie value, the token hash or `$argon2` |
| B10 | **Normalization boundary (6.6).** A hash created directly with `argon2` from the **decomposed** (non-NFC) form of a password does not authenticate with that password: login returns the generic `401`. A hash created from the NFC form authenticates with either the composed or the decomposed input. The test documents the boundary; it does not require supporting unnormalized legacy hashes |

**C. Rate limits**

| ID | Assertion |
| --- | --- |
| C1 | After 10 failing logins from one IP the 11th returns `429 RATE_LIMITED` with `Retry-After`; 10 successful logins before it do not consume the budget |
| C2 | **Pair limiter in isolation.** The test app is built with options that set the IP limit high (for example 100) and the pair limit low (for example 3). After 3 failed logins for one `(IP, email)` pair the 4th request for that pair returns `429 RATE_LIMITED`, **while the same IP can still fail-login a different email** (returns `401`, not `429`, proving the pair key and not the IP key tripped). Deleting the pair limiter makes this test fail. Distinct simulated client IPs use `X-Forwarded-For` with `TRUST_PROXY_HOPS=1` configured for the test app |
| C2a | A different simulated IP can still log in as the same email after the first IP's pair is limited (this is the `SPEC.md` row "another IP can still sign in as demo"). Stated honestly: at the specified equal thresholds this row alone cannot distinguish the pair limiter from the IP limiter (`SPEC.md` line 323); C2 is the test that does |
| C2b | At the `SPEC.md` thresholds (no overrides) 10 failed logins for one pair from one IP are followed by `429`; the test asserts only what is observable there (the combined effect) and is labeled as such |
| C2c | The key generator is IPv6-aware: two requests from different addresses in the same `/56` (simulated through `X-Forwarded-For`) share one counter; addresses in different `/56`s do not |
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
| D11 | **Renewal versus expiry race (8.2).** The resolve step reads a session near the idle limit; before its delete runs, the test advances `lastSeenAt` (as a concurrent request would). The conditional delete matches zero rows, the `Session` row **still exists**, and the stale request answers `401`. A second request then succeeds with the renewed session |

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
| F1 | Every code in the 4.4 table that a Module 3 route can produce is produced by at least one test, and each body equals the exact envelope (including no extra keys). **`CANONICAL_FORM_PROTECTED` is excluded**: its route is Milestone 2 and it is reserved in the table only; it gets its test with that route |
| F2 | An `async` route that throws and a synchronous throw both produce the `500` envelope; the log line contains only method, path and error class |
| F3 | No error body contains `stack`, `at `, SQL fragments, `$argon2`, `Prisma`, or the submitted password |
| F4 | Unknown `/api/*` path: `404 NOT_FOUND` envelope; SPA fallback (slice 4) does not apply to it |
| F5 | **Strict classification (4.3).** A route that throws a plain object `{ status: 418 }`, an `Error` with `statusCode: 400`, and a library-style error with an unlisted `type` each produce `500 INTERNAL_ERROR`, never the thrown status. A real oversized JSON body (`entity.too.large`) still gives `413`, malformed JSON still gives `400 BAD_REQUEST`, and a request path with invalid percent-encoding gives `400 BAD_REQUEST` |
| F6 | **Health exemption.** `GET /api/health` with a failing database still returns exactly `{ "status": "error", "database": "down" }` with `503` (the existing `app.test.ts` assertions stay unchanged), while every other `4xx`/`5xx` body in this matrix uses the envelope |

**G. Process and CORS configuration**

| ID | Assertion |
| --- | --- |
| G1 | **Slice 4.** Production startup without an explicit `CLIENT_ORIGIN` fails (if D10 option 3); with it set, the Origin guard accepts that origin only. `docker-compose.yml` and `render.yaml` are checked to set it (file read in review) |
| G2 | `trust proxy` remains `1` in production and `false` locally (existing test stays) |

**H. Helper reuse**

| ID | Assertion |
| --- | --- |
| H1 | Source check: the new auth code imports `hashPassword` and `verifyPassword` from `password.ts` and contains no `normalize("NFC")` and no `argon2` import |

**I. Client (D15)**

| ID | Assertion |
| --- | --- |
| I1 | Typecheck, lint and production build pass (CI) |
| I2 | Manual browser script (owner): sign-in at `/login` shows the generic error on `401` and the URL stays `/login`; **Use Demo Account** fills both fields and does not navigate; `/dashboard` while signed out redirects to `/login`; **a new registration ends on `/dashboard` showing the new user, with no further `/api/auth/me` call needed (DevTools Network), and a reload keeps the session**; signed in, reload keeps the session; Logout returns to `/login` and `/dashboard` then redirects; session expiry (delete the row in `psql`) leads to `/login` on the next navigation; register page shows **At least 15 characters** |
| I3 | Automated client tests (recommended D15: add the supported runner): `AuthService` initialization (`/me` 200 sets the user, 401 sets `null` with no redirect, network error sets the error state); register and login success hand the returned user to `AuthService` and navigate to `/dashboard`; the interceptor sends `X-Formline-Request: 1` on mutating methods only and `withCredentials` on all; the interceptor on `401` clears state and navigates to `/login` **except** for `POST /api/auth/login`; the auth guard waits for initialization and redirects a signed-out user; the login page shows the generic message on `401` and stays on `/login` |

**J. Image and CSP**

| ID | Assertion |
| --- | --- |
| J1 | `docker build` succeeds; the image contains the Angular `index.html` and the hashed assets; `GET /` returns it; an unknown non-API path returns `index.html`; an unknown `/api/x` returns the JSON `404` |
| J2 | Response `Content-Security-Policy` equals the approved policy and contains no `unsafe-eval` and no `unsafe-inline` in `script-src` |
| J3 | Owner browser check on the built app (Compose or the production image): app renders, **zero CSP violations** in the console, login works over the cookie rules of D12 |
| J4 | The image still contains `prisma/` and `prisma7.config.ts` and still runs as `node` (existing Docker rows) |

### 13.3 Verification rows

`M1-verification.md` already has Module 3 rows for most `SPEC.md` requirements (lines 53-92 of that file). The following behaviors from this plan have **no row yet** and are proposed additions. **This plan does not edit that file.** Adding the rows needs the owner's approval (slice 5):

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
| Atomic registration | If creating the first session fails, no `User` row remains and a retry succeeds (A10) |
| Pair limiter isolation | With the IP limit raised and the pair limit lowered, the pair key alone returns `429` while a different email from the same IP does not (C2) |
| Session renewal race | A stale expiry read does not delete a session renewed in the meantime (D11) |
| Error classification | An unlisted `status`/`statusCode` or parser `type` on a thrown error produces the `500` envelope (F5); health keeps its own `503` body (F6) |
| Production origin configuration | Production refuses to start without an explicit `CLIENT_ORIGIN`; Compose and Render set it (G1) |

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
npm test   # becomes a real run only if D15 (add the runner) is approved; today it is an echo and is recorded as N/A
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
6. **Argon2 load from successful logins (D20)**: partly capped by the limiter (in-flight requests count), residual exposure unmeasured until the Milestone 4 benchmark.
7. **Partial registration and session-expiry races** if the atomic write (5.2) and the conditional delete (8.2) are implemented differently from this plan. Tests A10 and D11 are the guard.
8. **New client dependencies (D14, D15)**: the router and, if approved, a test runner and DOM library.
9. **Production migration delivery (D16)**: Render's pre-deploy command is unavailable on the current plan; the deploy has no migration path until the owner chooses one.
10. **Demo email squatting on an unseeded database (D7).**
11. **Envelope churn** touches four existing assertions; reviewable but visible.

## 15. Decision register

Statuses: **Recommendation** (agent proposal, not approved), **Open** (no recommendation made because it is product intent), **Approved** (none yet). Recommendations from external reviewers (for example on D5, D14, D15 and the verification rows) are input, not approvals; only the owner's own decision moves a row to Approved.

| ID | Decision | Options | Recommendation | Status |
| --- | --- | --- | --- | --- |
| D1 | Error envelope shape and request id | A flat string with extras, B nested object, C problem+json; request id yes or no | B, no request id | Recommendation |
| D2 | Login password validation (no minimum, maximum 128 code points) | with or without a minimum at login | No minimum, keep maximum | Recommendation |
| D3 | Legacy valid hash handling | accept, accept and rehash, reject | Accept, no rehash now; rehash with the first parameter change | Recommendation |
| D4 | (a) Dummy verify after a throwing verify (best-effort timing, 5.5); (b) delete the incoming session at login; (c) whether a throw from `verifyPassword` on a **locked-format** hash stays `401` (the existing carry-forward contract, 6.4) or becomes `500` | (a) yes or no, (b) yes or no, (c) keep `401`, or split | (a) yes, with the documented limits; (b) yes; (c) keep `401` (owner-locked contract; change only by explicit owner decision) | Recommendation |
| D5 | Register fields (`User.name` is required, `SPEC.md` silent) | name, email, password; or derive name from the email local part; or other | **No recommendation from the plan** (product wording and layout). One external reviewer suggested name, email and password; that is input, not an owner decision | Open |
| D6 | Blocklist source, size, case handling | public list (license check) versus a short curated list; case-insensitive or exact | Entries of 15+ characters only; case-insensitive match; source chosen by the owner | Open (source) / Recommendation (rest) |
| D7 | Treat `demo@formline.app` as reserved at register (`409`) | yes or no | Yes | Recommendation |
| D8 | Logout without a valid session | `204` and clear the cookie, or `401` | `204`, idempotent | Recommendation |
| D9 | Cookie lifetime | session cookie, or `Max-Age` 7 days | 7 days, set at login only | Recommendation |
| D10 | Expected origin in production, and where its configuration lands | derive from Host, new env var, reuse `CLIENT_ORIGIN` with fail-fast | Reuse `CLIENT_ORIGIN`, required in production; fail-fast, Compose (`http://localhost:3000`) and Render values all in slice 4 | Recommendation |
| D11 | Local development transport | A proxy, B direct CORS | A, B as fallback | Recommendation |
| D12 | Compose (HTTP) and the `__Host-` cookie | accept and document, drop `Secure` via a switch, local HTTPS | Accept and document; no switch | Recommendation |
| D13 | CSP shape | 1 self scripts plus unsafe-inline styles, 2 autoCsp, 3 nonce | 1, with `inlineCritical: false` | Recommendation |
| D14 | New client dependencies | `@angular/router` yes/no; `@angular/forms` yes/no | Router yes, forms no | Recommendation |
| D15 | Client tests | no runner (manual script only), or add the Angular `unit-test` builder with `vitest` and a DOM library as pinned devDependencies | **Revision 2 changes this: add the runner.** The `SPEC.md` rule that a login `401` does not use the signed-out redirect, the auth guard and the initialization states are exactly where regressions hide, and they cannot be asserted in CI by manual steps. Cost: two or three exact-pinned devDependencies (`vitest`, one of `happy-dom` or `jsdom`; the builder's `vitest` peer range is `^4.0.8 \|\| ^5.0.0`, 2.5) and a client `test` target. Exact versions are chosen and verified in the slice. Manual browser steps (I2) remain for the cookie and CSP behavior tests cannot see | Recommendation |
| D16 | Production migration delivery | section 11.3 options A to E | Not gating Module 3; decide before the Milestone 4 deploy. **Revision 2:** A is unavailable on the free plan (verified); recommended is C (CI/CD job with a protected secret), B as the alternative, D only as an explicit owner choice; E rejected | Recommendation |
| D17 | `Session(userId)` index | add now, or later | Not now, so no schema change | Recommendation |
| D18 | Small items: `Cache-Control: no-store` on `/api`; optional CI image smoke step | include or not | Include the header; the CI step only with a named approval | Recommendation |
| D19 | PR granularity | one PR for the module, or one per slice | One PR (as Modules 1 and 2) | Recommendation |
| D20 | Resource control for password verification. Verified (2.3, 9.2): in-flight requests count against the per-IP limit, so one IP is capped at about 10 concurrent logins; sequential successful logins and many-IP concurrency are not capped | (a) accept per `SPEC.md` and benchmark in Milestone 4; (b) add a process-wide cap on concurrent password verifications (a small semaphore; excess requests wait or get `429`); (c) add an all-attempts limiter (this changes `SPEC.md` "Successful logins do not count" and needs owner approval) | (a) for Module 3 as the locked spec says, plus a **required Milestone 4 benchmark on the deploy host** with a pass threshold the owner sets before production exposure (for example: a burst of N concurrent successful logins completes without an out-of-memory restart and with login latency under a stated bound; the owner chooses N and the bound). Revisit (b) if the benchmark fails | Recommendation (threshold: Open) |

Not decided here and not decidable by the agent: any change to `SPEC.md`, the CI workflow, the Dockerfile, `render.yaml`, new dependencies, and the register field set (D5).

## 16. Doc delta, learning resources and plain-language summary

**Doc delta.** One new file (this document), revised once. No other file was changed. `SPEC.md`, `M1-verification.md`, the Module 2 plan and all rules are untouched. Revision 2 changed sections 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15 and added sections 17 and Appendix A; see section 17 for what changed and why.

**Plain-language summary.** Module 3 makes sign-in real. The server gets one consistent error format, then register, login, logout and "who am I" routes backed by database sessions in an `HttpOnly` cookie, with Origin and header checks and rate limits. Login uses the existing password helper, accepts any valid Argon2 hash (it does not reuse the demo seed's strict format check), and turns any hash failure into the same generic `401`. The browser gets Login, Register and a protected Dashboard shell. The Docker image gains the Angular build and a CSP. Local development uses `localhost` only, through an Angular dev proxy. Production migrations are a separate owner decision that does not block this module.

**Alternatives rejected:** running migrations at app start (races, missing tooling); CSRF tokens (redundant with the spec's layers); gating login on `isLockedFormatHash` (locks out valid legacy accounts); a `Session(userId)` index now (no query needs it yet); an environment switch to drop `Secure` in production (weakens production for local convenience).

**Learning resources** (for the owner to read; not verified here): MDN on `Set-Cookie` and the `__Host-` prefix, MDN on `SameSite` and "same-site versus same-origin", OWASP Cheat Sheets on Session Management, CSRF Prevention and Password Storage, the Prisma Migrate "deploy to production" guide, the Angular guides on `HttpClient` interceptors and on Content Security Policy, and the `express-rate-limit` configuration reference.

## 17. Revision 2: disposition of review findings

Two independent reviews of revision 1 were provided to this revision. This section lists each substantive finding **by topic** (the reviews numbered their findings differently, so topic is the common key), states whether the checkout confirms it, and names the section that changed. "Confirmed" means verified against a cited file in this repository or a cited library or vendor source; "Refuted in part" means the finding conflicts with a locked owner document; "Not verifiable here" means it needs the owner or a real run. No finding is treated as an owner decision.

| # | Topic | Verdict | Evidence | Change |
| --- | --- | --- | --- | --- |
| 1 | Revision 1 claimed the first migration needs no `Session(userId)` index and no change, without having read the migration | Confirmed (the claim was unsupported when written) | Now read: `server/prisma/migrations/20261219120000_init/migration.sql` lines 18, 30, 39, 54, 69, 81 (tables and indexes) and 85-100 (foreign keys); D17 stands on that evidence | 2.4, D17 |
| 2 | Git state paragraph was imprecise (branch ref, remote ref, the missing-space artifact in the pushed-branch terminal output) | Confirmed | `.git` ref files and the recorded `last_command` metadata; the missing space is a display artifact | 2.1 |
| 3 | The existing `errorHandler` trusts any thrown `4xx` `status`, so a library or plain object can pick the status | Confirmed | `server/src/error-handler.ts`; `body-parser/lib/read.js:195-199` sets the `type` strings used | 4.3 (strict classification), F5 |
| 4 | `CANONICAL_FORM_PROTECTED` appears in the Module 3 code table but no Module 3 route can produce it | Confirmed | `SPEC.md` line 348 attaches it to the owner delete/unpublish route (Milestone 2) | 4.4 (reserved only), F1 |
| 5 | The health `503` body is outside the envelope, contradicting "every error uses the envelope" | Confirmed | Existing `app.test.ts` health assertions | 1, 4.3, F6 |
| 6 | Registration creates the user and the session in separate steps, so a failed session insert leaves an orphan user and a later `409` | Confirmed (design risk) | Plan 5.2 (revision 1) | 5.2 (nested create), A10, risk 7 |
| 7 | The dummy hash was computed lazily on first use | Confirmed (a first request would be slower and a hash failure would land on a request path) | `SPEC.md` line 289 requires the dummy verify, not when to hash | 5.4 (compute at startup, before `listen`, inject via `AppOptions`), B6, B6b |
| 8 | Timing equalization was described as if it removed the user-enumeration timing signal | Confirmed overstated | Argon2 verify time depends on the stored hash's parameters; error paths differ in database work | 5.5 rewritten as best effort, no wall-clock tests (B6) |
| 9 | "All Argon2 exceptions at login should not become `401`" (a challenge to the contract) | **Refuted in part** | The owner-locked carry-forward in `M1-verification.md` and `M1-module-2-plan.md` lines 79-107 and 118 say a throw from `verifyPassword` on a stored hash is the generic `401`; a database failure remains `500` | 6.4 states the contract and offers D4(c) as the only path to change it |
| 10 | Legacy-hash scope: hashes created from non-NFC input cannot be supported by the unchanged helper | Confirmed | `server/src/password.ts` (`hashPassword` normalizes, `verifyPassword` normalizes the candidate) | New 6.6, B10, owner-visible limit |
| 11 | Expired-session delete races a concurrent renewal (stale read, then unconditional delete) | Confirmed (design risk) | Plan 8.2 (revision 1) | 8.2 (conditional delete on observed `lastSeenAt` and `expiresAt`; conditional renew), D11 |
| 12 | The pair-limiter test C2 could not distinguish the pair key from the IP key, because the spec thresholds are equal | Confirmed | `SPEC.md` line 323 says so explicitly | 9.2 (injectable thresholds, test-only), C2, C2a, C2b |
| 13 | IPv6 clients can evade per-IP keys | Confirmed (library feature) | `express-rate-limit` `ipKeyGenerator` (`index.d.ts:536-550`) | 9.2, C2c |
| 14 | D20's premise ("successful logins are not limited at all") was too broad | Confirmed, with a correction | `express-rate-limit` increments on arrival and refunds after a successful finish (`index.cjs:948`, `:845`, `:1081-1089`), so in-flight logins per IP are bounded; sequential successes and many-IP concurrency are not | 2.3, 9.2, D20 (options a to c, owner-set Milestone 4 benchmark threshold), risk 6 |
| 15 | Rate-limit counters are process-local | Confirmed (already `SPEC.md` line 327) | `SPEC.md` line 327 | 9.2 states the single-instance limit |
| 16 | Render's pre-deploy migration command is the proposed delivery path (option A) | **Confirmed unavailable on the current plan** | Render's pre-deploy documentation (free instances unsupported) and `render.yaml` (`plan: free`) | 11.3, 11.4, D16, risk 9 |
| 17 | Running `migrate deploy` from a workstation against production is the default proposal | Confirmed not the vendor recommendation | Prisma's deploy-to-production guidance recommends CI/CD | 11.3, 11.4, D16 (C or B recommended, D remains the owner's explicit choice) |
| 18 | Production Origin source and the Compose and Render values were not aligned | Confirmed | `docker-compose.yml` sets `CLIENT_ORIGIN` to `4200`; the image serves on `3000`; `render.yaml` has no value | 2.6, 3 (item 11), 9.1, 13.1 slice 4, G1, D10 |
| 19 | No automated client tests for the guard, the interceptor `401` rule and registration handoff | Confirmed (gap); recommendation changed | The Angular `unit-test` builder exists in `@angular/build` with a `vitest` peer range (2.5) | 13.2 (I2, I3), D15 (add the runner, new devDependencies, owner approval) |
| 20 | Successful registration should not need a follow-up `/api/auth/me` | Confirmed (design) | `M1-verification.md` already requires register to authenticate | 5.2, 10, I2 |
| 21 | Plan 13.3 referred to the review prompts and left the verification-file edit ambiguous | Confirmed | Section 13.3 (revision 1) | 13.3 (reworded; the file is not edited here), new rows added |
| 22 | The plan should quote the `SPEC.md` lines it relies on | Accepted | Appendix A | Appendix A |
| 23 | Mark every item as not owner-approved | Accepted | Section 15 had no Approved rows; header text now says so | 15 status paragraph |

### Not verified in this revision

- That Prisma's nested `create` with a nested `sessions: { create }` is atomic across both rows in this exact adapter configuration. The plan relies on Prisma's documented behavior; test A10 is the proof and needs the owner's run.
- Advisory-lock timeout behavior for a migration job (Prisma Migrate takes one); not tested here.
- Render's backup and restore behavior on the current plan.
- Real-browser cookie, CSP and dev-proxy `Origin` forwarding behavior (rows I2, J3, 7.2).
- Any server or client typecheck, lint, test or build result. Nothing was run for this revision.

### Decisions the owner still has to make

D2 to D4 (login validation, hash handling, session cleanup at login), **D5 (register fields)**, **D6 (blocklist source)**, D7 to D9, **D10 (production origin)**, D11 to D13 (dev transport, Compose cookie, CSP shape), **D14 (router dependency)**, **D15 (client test runner)**, **D16 (migration delivery)**, D17 to D19, and **D20 (password-verification resource control and the Milestone 4 benchmark threshold)**. All are Recommendation or Open in section 15; none is Approved.

## Appendix A. `SPEC.md` text this plan relies on (verbatim, line numbers from the current checkout)

Line numbers refer to `SPEC.md` as read for this revision. If `SPEC.md` changes, re-check them.

**Module scope (line 130 heading; lines 132-139)**

- Line 132: "Auth endpoints: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`."
- Line 134: "Register, login, and dummy unknown-email verification import the module 2 password helper. Module 3 must not copy NFC, Argon2id hashing, or verification."
- Line 135: "Protected routes return `401` when the session is missing, invalid, expired, or idle."
- Line 136: "Frontend: Clean Login and Register pages. Register shows **At least 15 characters**. Login has a 1-click **"Use Demo Account"** button that prefills the demo credentials and does not auto-login. Protected `/dashboard` shell with Logout. A `401` from `POST /api/auth/login` shows the generic login error and leaves the client on `/login`. It does not use the signed-out redirect that sends other routes to `/login`."
- Line 137: "Add the Angular production build to the Docker image and enable the production CSP that works with that built app."

**Passwords (lines 280-290)**

- Line 280: "Minimum 15 characters, maximum 128 characters"
- Line 289: "If the email is unknown at login, still run a dummy Argon2 verify"

**Sessions (lines 294-311)**

- Line 294: "Opaque server-side sessions stored in Postgres"
- Line 300: "Auth checks reject expired or idle sessions and delete those session rows when they are encountered"
- Line 304: "Absolute lifetime: 7 days"
- Line 305: "Idle timeout: 24 hours, never beyond the absolute lifetime"
- Line 306: "Update `lastSeenAt` only when the stored value is older than 5 minutes"
- Line 307: "Production cookie name: `__Host-formline_session`"
- Line 309: "Local HTTP cookie name: `formline_session`"

**Request security (lines 315-333)**

- Line 315: "Production serves Angular and Express from one origin. Do not enable credentialed CORS in production"
- Line 316: "Local Angular dev origin is allowlisted with credentials"
- Line 317: "State-changing requests require a matching `Origin`. Missing, `null`, or foreign `Origin` returns `403`"
- Line 321: "Login rate limit: 10 failed attempts per 15 minutes per IP. Successful logins do not count. A limited login returns `429`"
- Line 322: "Account-level login throttle: 10 failed attempts per 15 minutes per `(IP, normalized email)`. A limited pair returns `429`. This records the owner rule that one client must not lock `demo@formline.app` for every other visitor"
- Line 323: "Known limitation: with the same 10 failures / 15 minutes thresholds, one IP attacking one email reaches the IP limit at the same time as the pair limit. The pair throttle therefore does not add a separate blocking threshold under those equal numbers. Guessing spread across many IPs is also not capped. There is no global account lockout, because that would let anyone lock the shared demo account"
- Line 325: "Register rate limit: 5 attempts per hour per IP. A limited register returns `429`"
- Line 326: "Register returns `409` when the normalized email is already taken. That discloses whether an email is registered. Login unknown-email and wrong-password responses stay generic and return `401`. A generic register response can be reconsidered after the MVP, when email verification is in scope."
- Line 327: "Rate-limit counters live in process memory. This matches one container. A restart clears counters"
- Line 328: "Express `trust proxy` is configured from `TRUST_PROXY_HOPS`. Production default: `1`. Local default: `false`. Verify live `X-Forwarded-For` behavior during the Milestone 4 Render deploy"
- Line 329: "JSON body limit: 100kb on auth routes. A larger auth body returns `413`"
- Line 330: "Failed Zod validation returns `400`. Password length and blocklist failures also return `400`"

**Failure statuses (lines 337-348)**

- Line 340: "Wrong login password or unknown login email | `401` with a generic body"
- Line 345: "Login or register rate limit | `429`"
- Line 348: "Owner delete or unpublish of a canonical form | `403` with `CANONICAL_FORM_PROTECTED`"
