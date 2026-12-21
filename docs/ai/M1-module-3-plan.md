# Milestone 1, Module 3 plan: Authentication and Authenticated Application Shell

Status: **revision 8 plus owner approvals (section 15.1); implementation of slices 1 to 4 is owner-authorized in chat (2026-12-21).** This document itself changes no code. The approval covers what 15.1 lists and excludes D16 and the D20 benchmark threshold. No schema or migration change is authorized (D17), and no `SPEC.md` or `M1-verification.md` change is authorized except the slice 5 rows the owner approves later.

Facts in this plan cite a repository file and line, installed library source, or a documentation URL. What is not verified is listed in the first table of section 2.7 (the second table there lists what was verified from documentation and installed source). Recommendations are not decisions: a decision register row is approved only where the owner's approval is recorded in section 15.1.

Branch: `feat/m1-module-3-auth-shell`, created by the owner from `develop` at `a4ce2a6`. Implementation must never happen on `develop` (see `.cursor/rules/branch-workflow.mdc`).

**Gates:**

1. Owner approval of the decisions: **given** (15.1), except D16 and the D20 benchmark threshold (Milestone 4).
2. Implementation approval: **given in chat** for slices 1 to 4. The owner told the reviewers not to enforce the commit-hash prerequisite; no commit hash was supplied with the approval. The branch base is `a4ce2a6` (15.1).
3. Changes to `.github/workflows/ci.yml`, `Dockerfile`, `docker-compose.yml`, `render.yaml`, `client/package.json` and `angular.json`: **covered** only as far as 15.1 and the slice descriptions in 13.1 name them. The deploy workflow and `autoDeployTrigger` (D16) are **not** covered.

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
| `develop` and `origin/develop` pointed at `a4ce2a6fd6cab041259ebc112efc20ca6e74f47a` (the Module 2 squash commit) when this plan was first written. The feature branch `feat/m1-module-3-auth-shell` was created from it. The branch tip and the working-tree state change as this document is committed; they are read with `git`, not recorded here | `.git/refs/heads/develop`, `.git/refs/remotes/origin/develop` |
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
| The only indexes are the six primary keys and six unique indexes (`User_email_key`, `Session_tokenHash_key`, `FormSlug_slug_key`, `Form_formSlugId_key`, `FormField_formId_seedKey_key`, `Submission_formId_seedKey_key`). No `Session(userId)` index | `server/prisma/migrations/20261219120000_init/migration.sql:18,30,39,54,69,81` (primary keys) and `:85-100` (unique indexes) |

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

### 2.7 Not yet verified, and what was verified from documentation

| Claim | Command or evidence that would prove it |
| --- | --- |
| The working tree is clean and the branch contains only intended commits before implementation starts (no `git status` was run for this plan) | Owner: `git status --short; git log --oneline -3` |
| Express 5.3.0 forwards a rejected promise from an `async` handler to the error handler (documented Express 5 behavior, not observed here) | Slice 1 test: an `async` route that throws returns the 500 envelope |
| Prisma 7.10.1 with `adapter-pg` surfaces a duplicate-email insert as `PrismaClientKnownRequestError` code `P2002` (`M1-verification.md` carry-forward says to check) | Slice 2 test against `formline_test` |
| Express 5.3.0 `res.clearCookie` output for `__Host-` cookies (flags and `Max-Age`/`Expires`) | Slice 2 test asserting the exact `Set-Cookie` header |
| Whether Chrome, Edge and Firefox store and send a `Secure` cookie on plain `http://localhost` (matters for the production-like Compose stack) | Owner manual browser check, section 8.4 |
| Whether the Angular dev server proxy forwards the browser `Origin` header unchanged | Owner manual browser check, section 7.2 |
| Output directory of `ng build` (`dist/formline/browser`?) | Owner: `cd client; npm run build; Get-ChildItem dist\formline` |
| Which inline scripts or styles the built `index.html` contains, and whether Angular's runtime `<style>` injection needs `style-src 'unsafe-inline'` | Owner: inspect `client/dist/formline/browser/index.html` after `npm run build`; browser console on the built app |
| `@angular/common/http` provides `HttpClient` and `withInterceptors` in `22.3.4` | Slice 4 typecheck |
| Render database backup availability on the free plan | Render documentation, checked by the owner before the Milestone 4 decision |
| Whether Render waits indefinitely for a GitHub check that is blocked on an environment approval, how Render orders deploys of commits whose checks pass out of order, and whether Render can evaluate checks before a workflow's check run exists | Render documentation or a trial deploy in Milestone 4 (11.5) |
| The remaining Render API details that deploy pattern 1 in 11.5 depends on: the exact set of deploy `status` values and which of them are terminal (the endpoints themselves are verified below; the status vocabulary and the Retrieve deploy page could not be fetched here, two attempts timed out, so any list of statuses is unconfirmed until read from Render's reference, and the workflow must treat unknown statuses as stop, 11.5), the minimum API token scope for listing and retrieving deploys (a scoped token that lacks it gets `403 insufficient_token_scope`), how a deploy queued by a `202` hook response is identified, the response body fields of a deploy (for example which one carries the commit), and the behavior after a workflow run is interrupted | Render API reference and a trial deploy, Milestone 4 (11.5) |
| Whether Prisma 7.10.1 with `adapter-pg` sends `deleteMany` and `updateMany` with `OR` and range filters as **one** SQL `DELETE` or `UPDATE` statement (the 8.2 race argument needs one statement; a select followed by a delete by id would not get PostgreSQL's re-evaluation) | Slice 2 test S12 with query logging enabled in the test: the statement log shows (d) a single `DELETE ... WHERE` carrying the expiry predicates and (e) a single `UPDATE ... WHERE` carrying both `lastSeenAt` bounds and the `expiresAt` predicate, with a concurrently written newer `lastSeenAt` preserved (8.2) |
| Whether Prisma 7.10.1 reports **P3009** for a later `migrate deploy` while a failed migration is recorded, and **P3018** for the failing run (documented in the Prisma engines source through a search excerpt; not matched to 7.10.1) | Milestone 4 trial against a scratch database with a deliberately failing migration (11.4) |
| Whether a dashboard edit of a Blueprint-referenced variable survives a later Blueprint sync | Render documentation or a trial, Milestone 4 (9.1) |
| The exact `render.yaml` syntax for self-referencing `RENDER_EXTERNAL_URL` as `CLIENT_ORIGIN` (the mechanism is documented; the file itself is slice 4 work) | Render Blueprint validation in slice 4 |
| Argon2 worker concurrency and memory under many simultaneous successful logins from many IPs (memory and latency on a small instance) | Measured in Milestone 4 on the deploy host (`SPEC.md` line 288 says "benchmark on the deploy host"); acceptance threshold is owner decision D20 |
| Whether Prisma 7.10.1 with `adapter-pg` runs the nested create `user.create({ data: { ..., sessions: { create: ... } } })` as one atomic write. Prisma's current documentation says "every mutation is already atomic on its own" and that a `create()` with a nested relation "leaves none of its rows" when it fails (`https://www.prisma.io/docs/orm/prisma-client/queries/transactions`); that page is not matched to 7.10.1 and nothing was observed here | Slice 2 test A10: a test-only trigger makes the `Session` insert fail and no `User` row remains |

**Verified from external documentation and installed library source** (fetched or read 2026-12-21, not from memory):

| Claim | Source |
| --- | --- |
| Render auto-deploy modes are On Commit (default), After CI Checks Pass and Off; for GitHub checks "success, neutral, or skipped" count as passed; no deploy when zero checks are detected or any check fails. Blueprint field `autoDeployTrigger: commit \| checksPass \| off`. A deploy hook with `ref` and the dashboard "specific commit" option disable auto-deploys; the CLI `--commit` flag and API `commitId` do not | `https://render.com/docs/deploys` ("Configuring auto-deploys", "Integrating with CI", "Deploying a specific commit"); `https://render.com/docs/blueprint-spec` |
| `RENDER_EXTERNAL_URL` is, for a web service, "the service's full `onrender.com` URL (such as `https://myapp.onrender.com`)"; a Blueprint service can self-reference a built-in variable such as it under another key via `fromService`; `sync: false` prompts only during initial Blueprint creation | `https://render.com/docs/environment-variables`; `https://render.com/docs/blueprint-spec` |
| Prisma failed-migration recovery: each migration record has a `logs` column; recover with `prisma migrate resolve --rolled-back` (then fix and re-deploy; revert or make idempotent any partly applied steps) or complete manually and `prisma migrate resolve --applied` | `https://www.prisma.io/docs/orm/prisma-migrate/workflows/patching-and-hotfixing` |
| Prisma Migrate advisory locking has a 10-second timeout, not configurable; it can be disabled with `PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK` (since 5.3.0) | `https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production`, "Advisory locking" (page read in full) |
| PostgreSQL `READ COMMITTED`: an `UPDATE` or `DELETE` that finds a row already changed by a concurrent transaction waits for it and, if it committed an update, **re-evaluates the `WHERE` clause on the updated version of the row** (ignoring the row if it was deleted) | `https://www.postgresql.org/docs/16/transaction-iso.html`, "Read Committed Isolation Level". The project's database is PostgreSQL 16: `docker-compose.yml:8` and `.github/workflows/ci.yml:24` use `image: postgres:16`, `render.yaml:3` sets `postgresMajorVersion: "16"`. This is the documented behavior only; the Prisma statement shape and the real interleaving are proven by test S12 (see the unverified table above) |
| Render deploy hook responses: `200 OK` with a JSON body that includes the new deploy's ID (retrievable through the Render API's Retrieve deploy endpoint); `202 Accepted` when a different deploy is already in progress, the new deploy starts after the current one completes, **the body has no deploy ID**, and this occurs only in workspaces whose overlapping-deploy policy is Wait; `404` also when the `ref` commit is not found in the linked repository | `https://render.com/docs/deploy-hooks`, "Response format" (page read in full, 2026-12-21) |
| Render API `GET https://api.render.com/v1/services/{serviceId}/deploys` lists a service's deploys, with optional `status`, `createdAfter`, `createdBefore`, `updatedAfter`, `finishedAfter` and other filters, paginated (`limit` 1 to 100, default 20); a token without the minimum scope gets `403 insufficient_token_scope` | `https://api-docs.render.com/reference/list-deploys` (page read in full, 2026-12-21). The Retrieve deploy reference page timed out when fetched; that endpoint is named by the deploy-hooks page above |
| A Render service with a custom domain **keeps its `onrender.com` subdomain** until it is disabled; the subdomain can be disabled in the dashboard (Render Subdomain: Disabled) or with the API field `serviceDetails.renderSubdomainPolicy: disabled`, after which requests to it receive `404` and do not reach the service | `https://render.com/docs/custom-domains`, "Disabling your `onrender.com` subdomain" (page read in full, 2026-12-21) |
| GitHub Actions concurrency: at most one running and, by default, **one pending** run per group; a new pending run cancels and replaces the old one; `queue: max` allows up to 100; processing order follows when each run started waiting, not dispatch time, and is not guaranteed | `https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency` (official page, read through a search excerpt) |
| Parser error types and statuses, the router's path-parameter `URIError` (not mapped in Module 3), `serve-static` fallthrough, and `express-rate-limit`'s default `requestWasSuccessful` | Installed source: `server/node_modules/body-parser/lib/read.js`, `raw-body/index.js`, `router/lib/layer.js:333-336`, `serve-static/index.js:85-115`, `express-rate-limit/dist/index.cjs:845` (cited in 4.3 and 9.2) |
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
10. **`SPEC.md` "Successful logins do not count" against the rate limit.** It might be read as allowing unlimited concurrent Argon2 work. The library source shows the limiter counts a request on arrival and refunds it only after a successful response (2.3), so concurrent in-flight logins from one IP are capped at the limit. What stays uncapped is **sequential** successful logins from one IP (bounded by Argon2 latency) and concurrent logins from **many IPs**. See D20.
11. **Compose and Render do not set the production Origin.** Compose's `CLIENT_ORIGIN` is `http://localhost:4200` while the stack is served on `:3000`; `render.yaml` sets none (2.6). Under D10 both need an explicit value in the same slice as the production fail-fast (slice 4, section 13.1).
12. **`SPEC.md` asks for NFC before the length and blocklist checks, but also says Module 3 must not copy NFC.** Line 282: "Normalize with Unicode NFC before length check, blocklist check, hashing, and verification". Line 134: "Module 3 must not copy NFC, Argon2id hashing, or verification". Line 287 says the helper "owns Unicode NFC normalization" and that length checks and the blocklist "stay separate authentication policy checks". `password.ts` exports only `hashPassword`, `verifyPassword` and `isLockedFormatHash` (`password.ts:21`, `:30`, `:38`); the NFC call is inside the first two. The policy checks therefore need a normalized string that no current export provides. Surfaced, not decided: see D21.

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
- **Request id (approved, 15.1 D1): header only.** Each request gets a server-generated UUID, returned as `X-Request-Id` and written in the server log line; a client-supplied id is ignored. It is never in a response body, so the byte-identical login and `429` bodies (B2, C4) are unaffected.
- Internal logging stays as in `error-handler.ts:36-39`: method, path (no query), error class. Never message, headers, cookies, body, hash or token.
- A single `ApiError` class (code, status, optional details) and one `sendError` path produce every error body: thrown errors, the 404 fallback, the Origin guard, the rate-limit handler, and Zod failures.
- **Strict classification (replaces the current "trust any 4xx status" behavior, `error-handler.ts:10-20`).** The error handler recognizes exactly three families and turns everything else into the safe `500 INTERNAL_ERROR`:
  1. `ApiError` instances thrown by Formline code: public status and code come from the instance.
  2. **Errors from the JSON body parser, classified by where they came from.** The auth routes mount `express.json({ limit: "100kb" })` behind a small adapter (a wrapper that calls the parser and converts whatever it passes to `next(err)` into an `ApiError` before the global handler sees it). Everything that parser passes on is a fault of the request or of the parser's own stream handling, so the adapter maps by `type`, from the installed `body-parser` and `raw-body` source:

     | Parser `type` | Source | Status | `error.code` |
     | --- | --- | --- | --- |
     | `entity.parse.failed` | `body-parser/lib/read.js:195-199` (malformed JSON, and the strict-mode violation) | 400 | `BAD_REQUEST` |
     | `entity.too.large` | `raw-body/index.js:163-167`, `:260-263` | 413 | `PAYLOAD_TOO_LARGE` |
     | `request.aborted` | `raw-body/index.js:245-250` (client disconnected) | 400 | `BAD_REQUEST` |
     | `request.size.invalid` | `raw-body/index.js:277-281` (body length differs from `Content-Length`) | 400 | `BAD_REQUEST` |
     | `charset.unsupported` | `body-parser/lib/read.js:79-81`, `:95-97`, `:140-142`; the JSON parser only accepts `utf-*` (`types/json.js:56`) | 415 | `UNSUPPORTED_MEDIA_TYPE` |
     | `encoding.unsupported` | `body-parser/lib/read.js:231-233` (unknown `Content-Encoding`) | 415 | `UNSUPPORTED_MEDIA_TYPE` |
     | no `type`, status 400 | a corrupt compressed body: raw-body forwards the decompression stream error and `read.js:146` and `:157` wrap it as a 400 without a `type` | 400 | `BAD_REQUEST` |
     | `stream.encoding.set`, `stream.not.readable`, or any parser error that is not a 4xx | `raw-body/index.js:179-186` (these are `500`s by the library) | 500 | `INTERNAL_ERROR` |

     Trust here comes from **origin**, not from a `status` property: only errors produced inside the auth-route parser adapter are mapped this way. `entity.verify.failed` (`read.js:179`, status 403) cannot occur because no `verify` option is passed, and `parameters.too.many` / `querystring.parse.rangeError` (`types/urlencoded.js:90`, `:111`) cannot occur because no urlencoded parser is mounted. If a parser ever starts producing a `type` not in this table, the adapter treats it as `500` and the slice 1 test fails loudly. Slice 1 re-reads the installed `body-parser` and `raw-body` to confirm this table before it is coded.

     **`URIError` is not mapped in Module 3.** The only client-input source of a `URIError` in this stack is the router decoding a path **parameter** (`router/lib/layer.js:333-336` sets `err.status = err.statusCode = 400` on it). Module 3 has no path-parameter route, so no client input can produce one. The handler therefore has **no `URIError` rule** in this module: any `URIError`, with or without a `status` property, is an unrecognized error and a `500`. Note that `status === 400` is a property any code can set, so it is **not** a trustworthy origin marker by itself; when Milestone 2 adds the first parameter route (`/api/forms/:id`), that plan must add a trusted marker, for example a router-level `app.param` or a wrapper at the point of decoding that converts the error into an `ApiError`, instead of trusting the property. `express.static` 4xx errors do not reach the handler: `serve-static` is mounted with the default `fallthrough` and passes `4xx` to the next middleware (`serve-static/index.js:85-115`).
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
| Malformed JSON, aborted request, wrong body length, corrupt compressed body | 400 | `BAD_REQUEST` |
| Unsupported request charset or `Content-Encoding` on an auth body (**not in the `SPEC.md` status table**; added so no client input can produce a `500`; the alternative is `400 BAD_REQUEST`, part of D1) | 415 | `UNSUPPORTED_MEDIA_TYPE` |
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
4. For `/api/auth/login` and `/api/auth/register`: IP rate limiter, then `express.json({ limit: "100kb" })` (auth routes only, `SPEC.md` line 329), then Zod, then (login only) the `(IP, normalized email)` limiter, then the handler. **The IP limiter is the outer limiter and the pair limiter runs inside it**, so a `429` produced by the pair limiter travels back out through the IP limiter, which counts it (9.2, test C5(f)).
5. `cookieParser` already runs before routes; `requireAuth` applies to protected routes only.

`GET`, `HEAD` and `OPTIONS` skip steps 2 and 3 (`SPEC.md` line 320: "No state change on GET"). Nothing in Module 3 changes state on GET.

Order consequences, stated so they are tested: a request with a bad Origin never reaches a rate limiter or the parser; an oversized body returns 413 only after Origin and header pass; the IP limiter wraps everything after it, so it sees the `400`, `401`, `413`, `415` and the pair limiter's `429` responses and counts exactly those statuses (9.2, not the library default of every status of 400 or above).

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

Why not lazy: a lazily memoized promise adds the hashing cost to the first unknown-email request (a timing difference), and a promise that rejects once stays rejected, so unknown emails could return `500` while known emails return `401` until restart. Startup computation fails **loudly and once**: if hashing is broken the process does not start, instead of failing per request. A failure to build the dummy is an infrastructure failure and is never converted into `401`. The route handler contains no hashing code for the dummy, only a read of the precomputed string.

The dummy uses the current locked parameters, so an unknown email costs the same Argon2 work as a verify against a locked-format stored hash. A hard-coded literal is the alternative; it needs no startup work but must be regenerated whenever the parameters change.

### 5.5 Timing

This is a **best-effort** policy. It does not claim equal work for every possible stored hash, and no test asserts wall-clock timing (that would be flaky and would prove nothing about other machines).

What the design does equalize:

- Unknown email versus an existing account whose stored hash is **locked format** (every account the application itself creates): both run exactly one Argon2 verify at the locked parameters. Wrong password and correct password are the same work for a given account.
- Requests that fail validation (`400`) are fast by design and are independent of account existence.

What it does **not** equalize, stated plainly:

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

**Why every throw from `verifyPassword` becomes the generic `401`.** This is an existing owner-locked contract (recorded as D4(c), a settled contract, not an open choice), not a choice made by this plan:

- `M1-verification.md` carry-forward, "Module 3, malformed stored hash": login "must wrap the verify call so that any throw, including on a malformed stored hash or an unexpected throw on a well-formed one (a sampled `false` is not a proof), yields the generic `401`, never a `500`, and is logged without the hash or the password".
- `M1-module-2-plan.md` line 118: "Malformed-hash exceptions at login must become the generic `401`, never a `500`."
- The observed behavior of the installed library is that **malformed stored encodings make `argon2.verify` throw several different `TypeError` messages or a plain `Error`**, or return `false` (`M1-module-2-plan.md` lines 79-107). A narrower classification would have to key on those unstable native messages, which the Module 2 plan rejected (line 107: "No test pins any of those messages").

What the plan adds so a real operational failure is not invisible: the redacted log line `Login verification failed: <ErrorClass>` (no hash, no password, no message), plus a test (B5) that a **database** failure is a `500`, not a `401`. Only `verifyPassword` is inside the catch.

If the owner wants a different split (for example "throws on a structurally malformed hash are `401`; a throw on a locked-format hash is `500`"), that is a change to the carry-forward contract and needs an explicit owner decision to reopen D4(c); nothing in this plan assumes it. It would use `isLockedFormatHash` only **after** a throw, to classify the failure, never to decide whether to call `verifyPassword`. It is not the recommendation: it would turn a native fault on a locked-format hash into a `500` that distinguishes that account from an unknown email.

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
4. Expired at `now` when `now >= expiresAt` (absolute) or `now - lastSeenAt >= 24h` (idle): delete with a **state-based** predicate, not with the values this request happened to read: `deleteMany({ where: { id, OR: [ { expiresAt: { lte: now } }, { lastSeenAt: { lte: now - 24h } } ] } })` (`SPEC.md` line 300). `deleteMany` does not throw when the row is already gone. Why this closes the races, and why no retry loop is needed:
   - PostgreSQL's default `READ COMMITTED` level handles a concurrent change like this: the statement waits for the other writer and, if that writer committed an update, **re-evaluates the `WHERE` clause on the updated version of the row** and ignores the row if it was deleted (`https://www.postgresql.org/docs/16/transaction-iso.html`, "Read Committed Isolation Level"). So a delete of "rows that are expired at `now`" cannot remove a row that a concurrent request has just renewed.
   - `expiresAt` never changes and `lastSeenAt` only increases, so "expired at this request's `now`" is **monotonic**: once a row version is not expired at `now`, no later version is expired at that same `now`. The request takes **one** `now` at the start and uses it in every step. **Single clock (deployment constraint):** `now` comes from the application process, so monotonicity across requests assumes one clock, that is, one application instance at a time (the rate limiters assume the same, 9.2 "Single instance only"; both assumptions must be revisited together before any scale-out). This covers steady state **and** deploy transitions: if a platform briefly runs the old and the new process side by side during a deploy, two clocks serve requests at once. Before production, Milestone 4 verifies how Render overlaps instances during a deploy; if they overlap, either accept a bounded skew (system clocks of one host or one platform are normally synchronized, but this is not verified here) or take `now` from the database (`now()`), which this plan does not propose.
   - **Statement shape (unverified, 2.7):** the argument also needs `deleteMany` and `updateMany` to reach PostgreSQL as **one** `DELETE` or `UPDATE` statement carrying the whole `WHERE` clause. If Prisma first selected the rows and then deleted them by `id`, the re-evaluation would apply only to the `id`, not to the expiry predicate, and a renewed row could be deleted. Test S12 (13.2) checks the statement shape and the real interleaving against PostgreSQL 16.
   What happens next depends on the delete count:
   - **Count 1 (this request removed the row):** `401`, and clear the cookie unless the owner chooses option (b) of D22 (do not clear the cookie on a `401`; `SPEC.md` requires clearing only on logout, line 299).
   - **Count 0:** the row was deleted by someone else or renewed by someone else. The request does **not** answer `401` on that evidence alone (a `401` would make the Angular interceptor sign the user out of a live session). It **re-reads once** by `id`:
     - row absent: `401`, clear the cookie unless D22 option (b) (the session no longer exists);
     - row present: by the monotonicity above it is not expired at `now`, so a concurrent request renewed it; continue as authenticated (step 5) and send **no** `Set-Cookie`;
     - row present **and** expired at `now`: this cannot happen under the stated invariants (it would need `lastSeenAt` to move backwards or `expiresAt` to be shortened outside this design, for example by manual SQL). It is treated as an unresolved internal state: `500 INTERNAL_ERROR`, logged with the error class only, **no `Set-Cookie`**. It is never a `401` and there is no second delete or loop, so a race cannot turn into a false logout.
5. Otherwise, if `lastSeenAt` is older than 5 minutes, `updateMany({ where: { id, lastSeenAt: { lt: now - 5min, gt: now - 24h }, expiresAt: { gt: now } }, data: { lastSeenAt: now } })` (a state-based conditional update, so concurrent requests do not all write, an already-expired row is never renewed, and the renewal predicate and the step 4 delete predicate cannot both match the same row version at the same `now`). Idle timeout is 24 hours and never extends past `expiresAt`. Count 1 is normal. **Count 0 is not proof the session still exists**: it also happens when the row was deleted (logout, or another request's expiry delete), and it also happens when another request already renewed it. On count 0 the request re-reads once by `id`: row absent: `401`, clear the cookie unless D22 option (b); row present: continue (it is not expired at `now`, by monotonicity); row present and expired at `now`: the unresolved-state `500` above.
6. Attach `{ userId, sessionId }` to the request in a typed way (no `any`).

**Cookie clearing on a `401` from this middleware (steps 4 and 5 and the cookie-clearing assertions of S2, S11b, S11c, S11f) is proposed, not decided (D22).** If the owner picks D22 option (b), those `401` responses carry no `Set-Cookie`, and those tests assert its absence instead; nothing else in this section changes. Logout always clears the cookie.

Test seam: the session lookup is a small module whose read, delete and renew functions the tests can wrap, so a test can run a controlled action between any two of the steps above (renew the row, delete the row, or force a state the invariants forbid) without sleeps or timing. Tests S11 to S11f (13.2) use it. The seam simulates interleavings; it does **not** exercise PostgreSQL's row re-evaluation. Test S12 does, with two real database connections and no seam.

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

- Methods guarded: POST, PUT, PATCH, DELETE under `/api`. Applied at the router level so Milestone 2 and 3 routes inherit it. (Public submission `POST /api/public/forms/:slug/submissions` is same-origin in this MVP and therefore passes on the allowed host only, see the custom-domain bullet below; embedding a form on another site is out of scope.)
- **Expected origin (D10).** `SPEC.md` does not define it. Options: (1) compare `Origin` to the request's own origin derived from `Host` and the proxy-aware scheme (no configuration, depends on `trust proxy` correctness); (2) a new required env var; (3) reuse `CLIENT_ORIGIN` as the single allowed origin in every environment, and make production **fail fast at startup** unless `CLIENT_ORIGIN` is explicitly set. Recommendation: option 3. It adds no variable, is deterministic, and is testable. It requires setting `CLIENT_ORIGIN` for Compose (`http://localhost:3000`, because Compose serves the app on `:3000` and today sets `http://localhost:4200`, 2.6) and for Render (below). **Sequencing:** the production fail-fast in `env.ts`, the Compose change and the `render.yaml` change land together in slice 4 (13.1), so production can never be configured to require a variable that no config sets. Slice 1 compares against `CLIENT_ORIGIN` with the existing default and does not add the fail-fast.
- The comparison is exact string equality against the normalized allowed origin (`new URL(x).origin`).
- **Render value (D10).** The Render URL does not exist before the service does, so a literal value in `render.yaml` is not possible on first creation. From Render's documentation (2026-12-21):
  - *Self-reference (recommended).* `RENDER_EXTERNAL_URL` is, for a web service, "the service's full `onrender.com` URL (such as `https://myapp.onrender.com`)" (`https://render.com/docs/environment-variables`). A Blueprint can expose a service's own built-in variable under another key with `fromService` naming the service itself and `envVarKey: RENDER_EXTERNAL_URL` (`https://render.com/docs/blueprint-spec`, "Self-referencing environment variables"; it is not among the variables that cannot be self-referenced). `CLIENT_ORIGIN` then has the right value on first creation, with no manual step. The exact file syntax is confirmed in slice 4.
  - *`sync: false` (weaker).* It prompts for a value only during the initial Blueprint creation and is ignored on later updates (same page, "Prompting for secret values"), and it needs the URL in advance.
- **Custom domain.** A custom domain makes the browser origin differ from `RENDER_EXTERNAL_URL`. Render states that Blueprint-referenced variables "update to match the current value of the referenced property on each Blueprint sync" (same page), so a dashboard-only override of a Blueprint-managed `CLIENT_ORIGIN` may be overwritten (whether a dashboard edit survives a sync is **unverified**). Adding a custom domain therefore means **changing `render.yaml`** (replace the reference with the literal custom origin) as a named change, not editing the dashboard value.
- **Failure mode of the self-reference, stated plainly.** Because the variable is always set, the production fail-fast can never fire for it. If a custom domain is added and `render.yaml` is not updated, the app starts normally and **every state-changing request from the custom domain returns `403 ORIGIN_NOT_ALLOWED`** (Origin does not equal `CLIENT_ORIGIN`). This is a Milestone 4 deploy checklist item and a manual check: sign in on the custom domain after any domain change.
- **The `onrender.com` host keeps serving after a custom domain is added (verified, 2.7).** With a single allowed origin, either `CLIENT_ORIGIN` is the custom origin and every sign-in or other state-changing request from the `onrender.com` URL returns `403 ORIGIN_NOT_ALLOWED`, or it is the `onrender.com` origin and the custom domain fails. Reads still work on both hosts, and a session cookie is host-only (`__Host-`), so a session on one host is invisible on the other. **Public form submissions are state-changing `POST`s too** (`POST /api/public/forms/:slug/submissions`). The first bullet of this section says they pass because the page and the API share an origin; that holds **only on the allowed host**. On the other host the form page loads but the submission returns `403 ORIGIN_NOT_ALLOWED`. Once form links are shared on both hosts, "accept and document" stops being harmless, because respondents would see failing forms. **Recommendation: disable the `onrender.com` subdomain** when the custom domain goes live (Render then answers `404` for it without reaching the service), so there is exactly one host (this supports D10 option 3, a single allowed origin). The alternative is to accept that only the custom host works and never publish the other host. It is the owner's choice at Milestone 4. Neither choice needs a code change. Allowing more than one origin is not proposed (it would change D10). This is a Milestone 4 deploy checklist item.

### 9.2 Rate limits (`SPEC.md` lines 321-327), memory store

| Limit | Key | Counts | Window and cap | Response |
| --- | --- | --- | --- | --- |
| Login, per IP | `ipKeyGenerator(req.ip)` | **exactly** these statuses: `400`, `401`, `413`, `415`, `429`. Every other status is refunded (`2xx`, `3xx`, `5xx`, and any status not listed). The limiter is mounted on `POST /api/auth/login` only, after the Origin and header guards (5.1), so a guard `403` never reaches it; the statuses that can actually arrive are `2xx`, `400`, `401`, `413`, `415`, `429` and `5xx`. A `429` produced by the **pair** limiter also passes back through this limiter and is counted here too, **because the pair limiter is mounted inside (after) the per-IP limiter**: the IP limiter sees the response status the pair limiter produced. Mounting order on `POST /api/auth/login` is the one in 5.1 step 4 | 10 per 15 min | `429 RATE_LIMITED` |
| Login, per pair | `` `${ipKeyGenerator(req.ip)}\|${normalizedEmail}` ``; applied after validation so the key uses the normalized value | **`401` only.** Not counted: successes and every other status, including `5xx` | 10 per 15 min | `429 RATE_LIMITED` |
| Register, per IP | `ipKeyGenerator(req.ip)` | every attempt, whatever the outcome (`SPEC.md` line 325 counts "attempts", not failures) | 5 per hour | `429 RATE_LIMITED` |

**How "counts" is implemented (not the library default).** With `skipSuccessfulRequests: true`, `express-rate-limit@8.7.6` refunds a request only when `requestWasSuccessful(req, res)` is true, and the **default** is `response.statusCode < 400` (`index.cjs:845`, applied at `:1081-1089`). Under that default a `500` is not refunded, so a database outage would burn the login budget of every client, and the pair limiter would count `400`s and `500`s, not just `401`s. The plan therefore sets `skipSuccessfulRequests: true` together with an explicit `requestWasSuccessful` for each login limiter (the option exists, `index.d.ts:468`):

- per-IP login limiter: `requestWasSuccessful = !COUNTED.has(res.statusCode)` where `COUNTED = {400, 401, 413, 415, 429}` (so every other status, including `5xx`, is refunded, as the table states);
- per-pair login limiter: `requestWasSuccessful = res.statusCode !== 401` (only a credential failure consumes the pair budget);
- register limiter: no skip option, every attempt counts.

This is the reading of `SPEC.md` lines 321-322 ("failed attempts", "Successful logins do not count"): a server fault is neither a failed attempt nor a success, so it does not consume a client's budget. It is recorded as an interpretation in D20 so the owner can reverse it. Tests: C5 (below, in 13.2).

Notes:

- **IPv6 keys.** Any custom `keyGenerator` must wrap `req.ip` in `ipKeyGenerator` (exported by `express-rate-limit@8.7.6`, `index.d.ts:536-550`), so one IPv6 client cannot rotate addresses inside its subnet to dodge the limit. The built-in generator already does this with a default `ipv6Subnet` of 56 (`index.d.ts:433-446`). `req.ip` can be `undefined` in the types; the key generator handles that explicitly instead of casting.
- The pair key is built from the **submitted** email, whether or not the account exists, so a `429` reveals nothing about account existence.
- Limiters are constructed inside `createApp` (not at module level) so each test app has fresh counters.
- **Test-only thresholds.** `createApp` takes the limiter limits through its options object, defaulting to the `SPEC.md` values. This is the only way to observe the pair limiter separately, because at the specified equal thresholds the IP limiter and the pair limiter trip on the same request (`SPEC.md` line 323: the pair throttle "does not add a separate blocking threshold under those equal numbers"). Test C2 sets the IP limit high and the pair limit low; a second test, C2b, runs at the spec values and asserts only what is actually observable there (see 13.2).
- A `Retry-After` header is added on `429`; the `RateLimit-*` header set is a small decision for the implementer to confirm against `express-rate-limit@8.7.6` types (`retryAfter`, `handler` exist, 2.3).
- `SPEC.md` already records that with equal thresholds the pair limit adds no separate blocking threshold for one IP and one email; this plan does not alter that.
- `trust proxy` is `1` in production (`env.ts:20`); the live client-IP behavior is verified in Milestone 4, as `SPEC.md` already says.
- **Single instance only.** Counters live in process memory (`SPEC.md` line 327: "This matches one container. A restart clears counters"). With more than one replica each replica would count separately, so the effective limit would multiply. This is accepted for the one-container MVP and must be revisited with a shared store before any horizontal scaling. The session middleware's **single-clock** assumption (8.2) has the same trigger and must be revisited at the same time.
- **What "successful logins do not count" does and does not allow** (library behavior, 2.3): the limiter increments on arrival and refunds after a successful response finishes, so requests **in flight** count. With a limit of 10, an IP can have at most about 10 concurrent login requests before the 11th gets `429`. It does **not** cap sequential successful logins from one IP (each is refunded; throughput is bounded by Argon2 latency), nor concurrent logins from many IPs. That residual exposure is D20.

### 9.3 Body handling

`express.json({ limit: "100kb" })` mounted on the auth routes only, behind the parser adapter of 4.3 (the adapter replaces the current "trust any 4xx" handling, `error-handler.ts:10-20`). Oversized: `413 PAYLOAD_TOO_LARGE`; malformed JSON, aborted or wrong-length bodies, and corrupt compressed bodies: `400 BAD_REQUEST`; unsupported charset or `Content-Encoding`: `415 UNSUPPORTED_MEDIA_TYPE`. A missing or non-JSON `Content-Type` is not parsed (`req.body` stays undefined) and fails Zod validation with `400 VALIDATION_FAILED`.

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
- Interceptor: adds `withCredentials: true` and, on POST/PUT/PATCH/DELETE, `X-Formline-Request: 1`. On a `401` from any request **except `POST /api/auth/login` and the one startup `GET /api/auth/me` issued by the app initializer**, it clears auth state and navigates to `/login`. A `401` from login is returned to the Login page, which shows the generic message and stays on `/login` (`SPEC.md` line 136). A `401` from the startup `/me` is the normal answer for a signed-out visitor: it sets `user` to `null` and **does not redirect**, so a signed-out visitor can load `/login` and `/register` directly and stay there (without this exemption every cold load of `/register` would bounce to `/login`). The exemption is carried by a per-request flag (an `HttpContext` token set only by the initializer), not by matching the URL, so a later `/me` call from elsewhere would still follow the redirect rule. `POST /api/auth/register` errors (`400`, `409`, `429`) stay on the Register page.
- Auth state: one `AuthService` holding `user: Signal<User | null | undefined>` (`undefined` = not yet known). An app initializer calls `GET /api/auth/me` once: `200` sets the user, `401` sets `null` (not an error, no redirect loop), a network or 5xx failure sets an explicit error state the shell can show. The guards wait for the initial result, so a hard refresh on `/dashboard` neither flashes the dashboard nor redirects a signed-in user.
- Staleness: any later `401` anywhere resets the state through the interceptor, so a session that expired in another tab leads to `/login` on the next request. After logout the state is cleared on success; on a failed logout request the UI stays signed in and shows a generic error (it does not pretend to be signed out while the server session lives).
- Routes: `/login` and `/register` (a signed-in visitor is sent to `/dashboard`; minor, recommended), `/dashboard` (auth guard), default redirect to `/dashboard`, a wildcard to `/login`-or-`/dashboard` by state.
- Login page: email, password, **Use Demo Account** button that fills `demo@formline.app` and `FormlineDemo2026!` into the inputs and does **not** submit (`SPEC.md` line 222). The credentials are public by design (`SECURITY.md`).
- Register page: the helper text reads exactly **At least 15 characters** (`SPEC.md` line 136). Fields per D5. Field errors come from `details.fields`; `409` shows a generic "already registered" message; `429` shows a try-again message.
- **Register page: confirm password and show/hide (D23).** Below **Password** the form has a second field, **Confirm password**. It is checked in the browser only: the `POST /api/auth/register` body stays exactly `{ name, email, password }` and the confirm value is never sent. Behavior:
  - If the two values differ, submit makes **no request**, so a mismatch never counts toward the register limit (5 per hour, D20). The page shows **Passwords do not match.** on the confirm field after a submit attempt. The comparison is exact string equality of what was typed or pasted.
  - The check follows **both** fields: editing either one re-evaluates it, so the message clears as soon as the values match, including when the first password is edited after the confirm field was filled.
  - **One** toggle button shows or hides **both** password fields (their `type` switches between `password` and `text`). It is an eye icon (inline SVG, no new dependency) inside the right edge of the **Password** field and also reveals the Confirm field; it is `type="button"` so it can never submit the form, it starts in the hidden state, and its accessible name (an `aria-label`, the icon is `aria-hidden`) is **Show password** or **Hide password** to match the current state.
  - Both inputs carry `autocomplete="new-password"` and allow pasting, so password managers keep working.
  - Unchanged: the server password rules (15 to 128 code points, blocklist, no composition rules, D2, D6), the server field errors, the Login page, and the register rate limit.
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
| C. CI/CD deploy job runs `migrate deploy` with a production secret | After merge, before triggering the deploy | Yes | Checkout commit equals the deployed commit (only if the 11.5 ordering is configured) | Job fails and Render does not deploy that commit, **only if** Render is set to wait for the check or to deploy explicitly (11.5); under Render's default the deploy is not blocked | **The pattern Prisma's own guide describes** (GitHub Actions example with `DATABASE_URL` from a secret, 2.7). Needs the production connection string stored as a protected secret and a database reachable from the runner; adds a workflow file (separate approval) |
| D. Owner runs `prisma migrate deploy` from a workstation | Before the deploy, manually | Yes | Owner must run it from the deployed commit | Owner sees the error and stops | Prisma "do[es] not generally recommend" this (temporary `DATABASE_URL`, production URL stored locally; 2.7). Simplest and fits "owner owns migrations" (`SPEC.md` line 10), so it stays available as an **explicit owner choice**, not a default |
| E. Run inside the app start command | Every start of every instance | **No** (every replica and restart) | Tooling must exist in the runtime image | A failure crash-loops the app | **Rejected**: races across instances and overlapping deploys, requires DDL privileges at runtime, and the image is not a migration runner |

### 11.4 Recommendation (not an approved decision, D16)

Decide before the Milestone 4 deploy slice. This is a **deployment gate, not a Module 3 implementation gate** (11.1). The recommendation rests on two verified facts (2.7): option A is unavailable on the free Render plan, and Prisma recommends running `migrate deploy` from CI/CD, not from a workstation with a production URL.

Recommended: **a controlled pipeline step, option C** (a protected GitHub Actions job or environment that holds the production `DATABASE_URL` as a secret and runs `prisma migrate deploy` from the same commit before the deploy is triggered), with **B** as the alternative if the owner does not want a production credential in GitHub. **D stays available** if the owner explicitly accepts running it manually, in which case the owner supplies the URL inline for one command and never stores it. Either automated option still needs: a database reachable from outside Render (to be checked for the managed database on the current plan, unverified) and a separate approval for any workflow file. Milestone 4 also wants a seed on deploy, which should reuse the same mechanism (`SPEC.md` Milestone 4: "Run seed safely on startup or via deploy release command"). Whether the live demo stays on the free plan (which has no pre-deploy command) is a Milestone 4 owner decision. **Picking C or B is not enough on its own: Render must also be told to wait for it. Section 11.5 states that ordering requirement.** In every option:

- Order: back up (when the platform allows), apply migrations, then deploy the application version that needs them.
- Migrations are **forward-compatible**: expand then contract. A migration that the previous application version cannot run against must not ship in the same release as the code that needs it.
- Prisma Migrate has no down migrations. Whether the free Render database offers backups is unverified.
- **A failed migration is not recovered by simply adding another migration.** Prisma's production guide (`https://www.prisma.io/docs/orm/prisma-migrate/workflows/patching-and-hotfixing`, "Failed migration", verified 2026-12-21) says each migration in `_prisma_migrations` has a `logs` column storing the error, and gives two recovery paths. **Before choosing either, the owner inspects the actual database state** (which statements of the failed migration were applied, and the `logs` column); a failed migration is never marked applied or rolled back on assumption.
  1. *Roll back and re-deploy.* Mark the migration as rolled back with `npx prisma migrate resolve --rolled-back "<migration_name>"` (this updates its `_prisma_migrations` record so it can be applied again). If the migration was **partly** applied, either make the migration idempotent (for example `CREATE TABLE ... IF NOT EXISTS`) or manually revert the completed steps; fix the root cause; copy any changed migration back to source control; then run `prisma migrate deploy` again.
  2. *Complete manually and mark applied.* Manually perform the remaining steps so they exactly match the migration file, then `npx prisma migrate resolve --applied "<migration_name>"`.
  Both go through the same controlled step as the deploy (11.4), not an ad-hoc local session against production. While a failed migration is recorded, a later `migrate deploy` reports **P3009** ("migrate found failed migrations in the target database, new migrations will not be applied", 2.7), so nothing further is applied until one of the two paths above is completed; the run that failed reports P3018 with the database error. The match of those codes to Prisma 7.10.1 is not confirmed.
- **Concurrent runs fail instead of waiting.** `prisma migrate deploy` takes a PostgreSQL advisory lock with a 10-second timeout that is not configurable (`https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production`, "Advisory locking", 2026-12-21). A second concurrent run therefore errors with a lock timeout rather than queueing. The pipeline serializes production migration jobs (11.5). Setting `PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK` removes the guard and is not recommended.
- Development-only commands stay development-only: `test:reset` is guarded by database name and loopback host (`reset-test-database.ts`, `test-database.ts`), and `npm run prisma:migrate` is `prisma migrate deploy`. The production connection string must never be placed in the local root `.env` or in the CI test job; the only CI use is the protected migration job of option C (11.5), and for option D the owner supplies it inline for a single command. No script in the repository wraps `migrate reset` against a non-test database.
- The Module 3 `Dockerfile` change must keep `COPY --from=build /app/prisma` and `prisma7.config.ts` in the runtime image so a later decision (A or B) is not made harder.

### 11.5 Deploy ordering: migrate before Render deploys (requirement for options B and C)

A migration job in GitHub Actions does **not** by itself run before Render deploys. Render's default for a new service is to deploy on every push to the linked branch (`autoDeployTrigger` omitted means `commit`; `render.yaml` sets none today). The two would run concurrently, and the new code could start against an old schema. Facts, from Render's documentation (`https://render.com/docs/deploys`, "Configuring auto-deploys", "Integrating with CI", "Deploying a specific commit"; `https://render.com/docs/blueprint-spec`, `autoDeployTrigger`; verified 2026-12-21):

- Auto-Deploy has three modes: **On Commit** (default), **After CI Checks Pass** (a deploy only after all the repo's CI checks for that commit pass) and **Off**. In a Blueprint the field is `autoDeployTrigger: commit | checksPass | off`.
- For GitHub checks, Render treats a check as passed if its conclusion is **`success`, `neutral` or `skipped`**. Render does not deploy if **zero checks** are detected or **any check fails**.
- A manual deploy can name a commit. A deploy hook with `ref` and the dashboard "specific commit" option disable auto-deploys; the CLI `--commit` flag and the API `commitId` field do **not**.

GitHub Actions concurrency facts (`https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency`, read through a search excerpt of the official page, 2026-12-21): at most one job or run in a concurrency group is running; by default **at most one is `pending`, and a newly queued run cancels and replaces the existing pending run** (`queue: single`); `queue: max` allows up to 100 pending runs; runs are processed first-in-first-out by the time each **started waiting** on the group, **not by dispatch time, and the documentation says ordering is not guaranteed**.

Consequences that rule out a plain "migration job in a concurrency group, Render waits for it" design:

- Runs for commit A and a later commit B can enter the group in either order. B can migrate and deploy first, and A's job can then finish "successfully" (its migrations are already applied) and make A's checks pass afterwards. The documentation Render provides states that `checksPass` waits for each commit's checks; it does **not** state that Render refuses to deploy an older commit after a newer one. **Unverified:** how Render orders deploys of two commits whose checks pass out of order, and whether Render can evaluate checks before the migration workflow's check run exists (the "zero checks detected" window).
- With the default `queue: single`, a pending run is **cancelled** when a newer one arrives. A cancelled migration run is a failed check for that commit, so Render will not deploy it (safe, but that commit then never deploys by itself).
- An older application version deployed against a newer schema is **not** covered by expand-then-contract: a later "contract" migration (dropping a column the older code reads) breaks it. So out-of-order deployment must be prevented, not tolerated.

**Requirement (D16 is not approvable without it).** If the owner chooses an automated option (B or C), the design must be one of these two patterns. **Pattern 1 is recommended; pattern 2 is an alternative that is not acceptable until the stale-commit gap above is shown closed.**

1. **One controlled production deploy workflow (recommended).** `render.yaml` sets `autoDeployTrigger: off`, so pushes never deploy by themselves. One workflow, triggered by pushes to the production branch, performs the whole operation in a single job (so the migration and the deploy cannot be separated):
   - serialize the **entire** job with a workflow `concurrency` group and `cancel-in-progress: false`. `queue: max` is a **convenience**, not a requirement: it keeps more than one pending run so fewer commits are skipped. Correctness comes from the stale-commit guard and the reconciliation rule below, not from queue order or queue size, and the behavior of `queue: max` rests on a search excerpt (2.7). The plan assumes any run can be lost (cancelled, replaced, interrupted, or dropped at the 100-run limit, whose exact behavior is unverified);
   - **stale-commit guard:** after acquiring the group and before migrating, compare `github.sha` with the current head of the production branch; if it is not the head, end the run as a no-op that is **not** followed by a deploy (a newer commit's own run is responsible), so an older commit can never be deployed after a newer one;
   - check out `github.sha`; run `prisma migrate deploy` against the production database; any failure ends the job and **no deploy is triggered**; there is no `if:` path that skips the migration and continues to the deploy step;
   - **reconciliation before migrating (Render's state, not GitHub's):** GitHub's concurrency group only protects the lifetime of GitHub runs; it does not lock Render. A runner can be cancelled, time out or lose its connection after the migration or after the hook call while Render keeps deploying. So before `migrate deploy`, the job lists the service's deploys through the Render API (`GET /v1/services/{serviceId}/deploys`, with the `status` filter, 2.7) and, if any deploy is not in a terminal state, waits for it to finish within a bounded timeout and **fails closed** (no migration, no deploy) if it does not, or if the state cannot be read. It never migrates merely because the previous GitHub run no longer exists. The exact `status` values and which are terminal are unverified (2.7) and are confirmed in Milestone 4 before this pattern is approved. **Unknown means stop:** a deploy record with a status the workflow does not recognize, missing fields (for example no commit), or inconsistent timestamps is treated as an unknown state and fails closed; a status is never assumed to be finished just because it is not on a list of running values, so a future Render status cannot let a migration run during a deploy. **This narrows the window, it does not close it:** a dashboard deploy can still start between the state check and `migrate deploy` (residual risk and checklist rule below, and §12);
   - only after the migration step succeeds, trigger Render for **that exact commit** (deploy hook with `ref=<github.sha>`, which also disables auto-deploys, or the API with `commitId`);
   - **handle both hook responses (verified, 2.7):** `200` returns a deploy ID to poll. `202` (a different deploy is in progress and this one starts after it; Wait policy only) returns **no ID**, so the job does not poll by ID: it locates the deploy through the list endpoint (created after the hook call, for this commit) and polls that, and it **fails closed** if it cannot identify the deploy within a bounded timeout. Because the reconciliation rule runs first, a `202` should be rare and indicates an out-of-band deploy;
   - keep the group occupied until the identified deploy reaches a terminal state (polling `GET /v1/services/{serviceId}/deploys/{deployId}` or the list endpoint), so the next commit's migration never runs while the previous version is still starting. The job reports failure unless the deploy is live;
   - **migration ahead of code is expected after a failure:** if the migration succeeds and the deploy then fails or the job is interrupted, the schema is ahead of the code that is still running. This is safe only because every migration follows expand-then-contract (11.4): the running code must tolerate the new schema. A later run for the branch head is idempotent (`migrate deploy` with nothing pending is a no-op) and then deploys, which is the recovery;
   - **recovery for a lost run:** the workflow also accepts a manual trigger (`workflow_dispatch`) that runs the same job for the current branch head, subject to the same stale-commit guard and reconciliation. **The manual trigger takes no commit or ref input and refuses to run from any ref other than the production branch**: `workflow_dispatch` lets the person choose the branch in the GitHub UI, so the job must verify `github.ref` is the production branch and `github.sha` is its head, and otherwise end as a no-op without deploying. Otherwise it could bypass the stale-commit guard the pattern relies on. If a run is cancelled, replaced, dropped at the queue limit or interrupted and no later run exists, the owner re-runs it for the head commit. Checklist rule: after each merge to the production branch, confirm in the Render dashboard that the live commit equals the branch head;
   - GitHub environment protection (required reviewers) on the job gives a human approval before production migration, at the cost of waiting.
   This needs a Render deploy-hook or API credential (a token with the minimum scope for listing and retrieving deploys, 2.7) and the production `DATABASE_URL` as protected secrets.
   **Residual risk and checklist rule.** With `autoDeployTrigger: off`, the controlled workflow is the only intended path, but nothing in the repository stops other paths: a manual "Deploy latest commit" in the dashboard, a Render rollback, or a restart bypasses the migration and the stale-commit guard (a rollback can run older code against a newer schema). Rule for the Milestone 4 deploy checklist: **deploy only through the workflow** (including its manual trigger); never use the dashboard deploy or rollback actions on this service, and treat a live commit that differs from the last workflow run as an incident. This is a residual risk the owner accepts or rejects with D16.
2. **Render waits for CI (`autoDeployTrigger: checksPass`), alternative.** The migration job runs in a workflow on pushes to the production branch, checks out `github.sha`, and is serialized in a concurrency group. Rules: it must never be skipped (a skipped check counts as passed on Render, 2.7); a final aggregate job (`if: always()`) fails unless the migration result is exactly `success`, and Render waits for that aggregate check; the same stale-commit guard must exist inside the migration job **and** a skipped-as-stale run must not count as a passing check that lets Render deploy the stale commit. Because that last property is not documented by Render, this pattern is acceptable only after the owner (or a Milestone 4 trial deploy) demonstrates the stale-commit behavior.

Either pattern changes `render.yaml` and adds a workflow file; each needs its own named owner approval (gates, section 1). Option D (the owner running `migrate deploy` by hand) has no automation: the owner runs it, confirms success **before** the deploy, and `autoDeployTrigger: off` (or manual deploys of a named commit) is still needed so a push cannot deploy first.

**Milestone 4 deploy checklist (collected from sections 8.2, 9.1 and 11.5; nothing here is a Module 3 gate):**

- Run the reconciliation step against a real deploy history that includes a **failed** and a **cancelled** deploy, and record every `status` value actually seen. Read the status vocabulary from Render's API reference (not from this plan), classify each value as running or terminal, and confirm that an unrecognized status stops the workflow.
- **Interrupted-workflow recovery:** cancel the GitHub run after it has triggered Render while that deploy is still active, then run the manual trigger for the branch head. Confirm that reconciliation sees the active deploy and neither migrates nor deploys again until it reaches a terminal state.
- Confirm the minimum Render API token permission for listing and retrieving deploys (and for triggering one, if the API rather than a deploy hook is used), and how a deploy queued by a `202` hook response is identified.
- Confirm the workspace's overlapping-deploy policy (`Wait` or `Override`) in the dashboard instead of assuming a default, because the `202` handling exists only under `Wait`.
- Check how Render hands over from the old instance to the new one during a deploy, including in-flight requests on the old instance, for the single-clock constraint (8.2) and the single-instance limiter assumption (9.2).
- Deploy only through the workflow; never use the dashboard deploy or rollback actions; after each merge confirm the live commit equals the branch head.
- After any custom-domain change: update `render.yaml` `CLIENT_ORIGIN`, disable or deliberately keep the `onrender.com` host, and sign in and submit a public form on the live host (9.1).
- Confirm P3009 and P3018 behavior on a scratch database with a deliberately failing migration (11.4).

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
| Renewed session deleted by a stale concurrent read | State-based delete and renewal predicates with one `now` per request (monotonic, so no race can resolve to a `401`); on a zero-row delete or renewal the request re-reads once and continues if the row exists; cookie cleared only when this request removed the row or found it absent (8.2); tests S11 to S11f and S12 | **Proposed residual risk, not accepted by the owner (D22).** A stale in-flight `401` response that clears the cookie can arrive after another tab has logged in and set a new cookie, wiping the new cookie (the user sees a signed-out state and signs in again). It needs a narrow overlap of expiry and a new login in another tab, and fails safe. It exists only because the middleware clears the cookie on `401`; `SPEC.md` requires clearing only on logout (line 299), so D22 option (b) removes the risk instead of accepting it |
| Render service deployed outside the controlled workflow (manual "Deploy latest commit", rollback, restart, or another deploy path) | With `autoDeployTrigger: off`, pushes never deploy; the controlled workflow is the only intended path (11.5) | **Proposed residual risk.** Dashboard deploy, rollback and restart actions bypass the migration step: new code can start before its migration, or a rollback can run older code against a newer schema. Mitigations are a checklist rule (deploy only through the workflow; use the workflow's re-run or manual trigger for the branch head) and expand-then-contract migrations (11.4); nothing in the repository prevents the dashboard actions |
| Unknown 4xx from a library or bug exposed as a client error | Error handler trusts only `ApiError` and the errors produced inside the auth-route parser adapter (4.3); tests F5, F5a | None identified |
| Demo email squatting before the first seed | D7 (reserve the demo email at register) | Without D7 a visitor could register `demo@formline.app` on an unseeded database; the next seed would then take over that row |
| Log leakage | Redacted error handler; tests that capture all console output while a distinctive password, cookie and token are used and assert none appears | Third-party library logging is assumed quiet; the test covers what runs |
| Information in errors | Section 4 envelope; stack, SQL and hash checks | None identified |

Argon2 hashing runs through the library's asynchronous native path. No claim is made here about how many concurrent verifications a small instance tolerates; that is measured in Milestone 4 on the deploy host (`SPEC.md` line 288: "then benchmark on the deploy host"). D20 asks the owner to set the acceptance threshold for that benchmark and to say whether a concurrency cap on password verification is wanted.

## 13. Implementation slices, acceptance criteria and tests

The slices are reviewed in this order. Whether they land as one PR or several is D19 (Module 1 and 2 used one PR per module).

### 13.1 Slices

**Slice 1: error envelope and request guards**

- Behavior: envelope (section 4); 404 fallback and `errorHandler` rewritten with the strict classification and the auth-route JSON parser adapter (4.3: parser `type` table, 415; no `URIError` rule in this module); Origin and header guards; auth-scoped JSON body limit; `Cache-Control: no-store` on `/api`.
- Likely files (existing): `server/src/error-handler.ts`, `server/src/app.ts`, `server/src/app.test.ts`. `server/src/env.ts` is **not** changed in this slice: the production fail-fast for `CLIENT_ORIGIN` moves to slice 4 together with the Compose and Render values (D10, 9.1). New files are named in the slice review; the repository has no existing `routes/` or `middleware/` directory (`server/src` is flat apart from `seed/` and `testing/`), so the layout is an implementation-slice decision the owner reviews.
- Dependencies: none. No new package.
- Tests: section 13.2, groups E and G.

**Slice 2: auth core**

- Behavior: session helpers (token, hash, create, resolve, conditional delete); `requireAuth`; register (atomic user and session), login, logout, me; password rules and blocklist; rate limiters with `ipKeyGenerator`, options-injected thresholds and the explicit `requestWasSuccessful` counting rules (9.2); the stale-read re-read in `requireAuth` (8.2); the NFC mechanism chosen in D21; dummy hash computed at startup and passed in through the options object (`src/index.ts` awaits it before `listen`).
- Likely files: new auth modules and tests under `server/src`, `server/src/app.ts` (mounting), `server/src/index.ts` (startup dummy hash), a blocklist data file (D6). No schema change.
- Dependencies: slice 1; `password.ts` unchanged unless the owner chooses D21 option 2 (an additive export), which needs that authorization named.
- Tests: groups A to C, S (sessions; the letter S keeps test IDs from colliding with decision IDs D1 to D22), F, H.

**Slice 3: client shell**

- Behavior: section 10; dev proxy (D11).
- Likely files: `client/src/app/*` (new pages, services, interceptor, guards, routes), `client/src/app/app.config.ts`, `client/src/app/app.html`, `client/angular.json` (proxy, and the `test` target if D15 adds a runner), `client/package.json` and lockfile (router, D14; test runner devDependencies, D15).
- Dependencies: slice 2 contract. If D15 is approved, a `Test client` step in `.github/workflows/ci.yml` (a separately approved workflow change, 13.4) is needed for the client tests to run in CI.
- Tests: group I (see D15).

**Slice 4: image, static serving, CSP**

- Behavior: Docker client stage and copy; `express.static` with SPA fallback; production CSP; **the D10 production origin configuration, all in this one slice**: the `env.ts` fail-fast (production refuses to start without an explicit `CLIENT_ORIGIN`), `docker-compose.yml` `CLIENT_ORIGIN=http://localhost:3000` (it is `http://localhost:4200` today, 2.6) and the `render.yaml` value (the service's own `RENDER_EXTERNAL_URL` self-referenced as `CLIENT_ORIGIN`, 9.1). Landing them together means production is never configured to require a variable that no config provides.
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
| B2 | Unknown email, wrong password, corrupt stored hash (each shape that makes `verify` throw), stored hash for which `verify` returns `false`: all return status `401`, byte-identical body `INVALID_CREDENTIALS`, the same header names (ignoring `Date`), **no `WWW-Authenticate` header** (`SPEC.md` line 302), and no `Set-Cookie` |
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
| C5 | **Counting rules (9.2), with test-only thresholds so each budget is observable.** (a) A wrong password consumes both the IP budget and the pair budget: with the pair limit 3, three wrong-password logins make the fourth return `429`. (b) A successful login consumes neither: with the same limits, ten successful logins followed by a wrong-password login all stay below the limits and the wrong password still returns `401`. (c) **A database `500` consumes neither:** with the database made to fail on the user lookup (test double), five consecutive logins return `500 INTERNAL_ERROR`, and afterwards the same client's wrong-password login is `401`, not `429`, and the pair budget still allows its full count of failures. (d) A validation `400` and an oversized `413` consume the **IP** budget but not the **pair** budget (the pair limiter runs after Zod and counts `401` only). (e) Register: a successful registration, a `409` and a `500` each consume one of the five attempts. (f) **A pair-generated `429` also consumes the IP budget**: with the IP limit 5 and the pair limit 3, three wrong passwords for one email, then two further attempts (both `429` from the pair limiter), leave the IP budget exhausted, so a sixth attempt for a **different** email from the same IP is also `429`. This depends on the mounting order of 5.1 step 4 (the pair limiter runs inside the IP limiter, so the IP limiter sees the pair's `429`); a test that mounts the limiters in the other order fails, which is intended |
| C2c | The key generator is IPv6-aware: two requests from different addresses in the same `/56` (simulated through `X-Forwarded-For`) share one counter; addresses in different `/56`s do not |
| C3 | The 6th register from one IP within the window returns `429` |
| C4 | A `429` for an unknown email and for a known email differ in nothing observable |

**S. Sessions**

| ID | Assertion |
| --- | --- |
| S1 | `GET /api/auth/me` with a valid cookie returns the user; no cookie, garbage cookie, unknown token: `401 UNAUTHENTICATED`, no `WWW-Authenticate` header |
| S2 | A session with `expiresAt` in the past returns `401`, its row is deleted, and the response clears the cookie (D22 option (a); under option (b) it carries no `Set-Cookie`) |
| S3 | A session with `lastSeenAt` older than 24 hours (margin for the 5-minute granularity) returns `401` and the row is deleted; a session at 23 hours is accepted |
| S4 | A session older than 7 days by `expiresAt` returns `401` even when `lastSeenAt` is recent |
| S5 | `lastSeenAt` is not rewritten within 5 minutes and is rewritten after 5 minutes |
| S6 | Logout deletes the row, the `Set-Cookie` clears with the exact attributes of 8.3, and the same cookie then gets `401` |
| S7 | Logout without a valid session behaves per decision D8 |
| S8 | Production configuration emits `__Host-formline_session` with `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, and no `Domain`; development and test configuration emit `formline_session` with no `Secure` |
| S9 | The demo replace scenario of 8.6, steps 1 to 7 |
| S10 | The database never contains the raw token (search the `Session` table for the cookie value) |
| S11 | **Renewal versus expiry race (8.2), the stale request survives.** The test wraps the session lookup's read so the first read returns an idle-expired snapshot while the test has already renewed the database row (new `lastSeenAt`). The state-based delete matches zero rows, the request re-reads, finds the row not expired at `now`, and answers **`200`** (for `GET /api/auth/me`); the `Session` row still exists; the response carries **no `Set-Cookie`** (no clearing cookie). Removing the re-read, or answering `401` on a zero-row delete, makes this test fail |
| S11b | Same stale first read, but the row was deleted between the read and the delete (the test deletes it): zero rows, the re-read finds nothing, `401 UNAUTHENTICATED` with the clearing `Set-Cookie` (D22 option (a); none under (b)), no `WWW-Authenticate` |
| S11c | Genuinely expired session, no race: the delete removes the row, `401` with the clearing `Set-Cookie` (D22 option (a); none under (b)), the row is gone (`SPEC.md` line 300). Same for an absolutely expired session whose `lastSeenAt` is recent |
| S11d | **Second interleaving.** After the zero-row delete and **between the re-read and the response**, the test renews the row again (and, in a second case, deletes it). Renewed: still `200`, no `Set-Cookie`. Deleted after the re-read saw it: the request is already authenticated by its re-read and answers its handler result, and the **next** request gets `401`. There is **no second delete** whose loss could be turned into a `401` |
| S11e | **Forbidden state.** The test forces the re-read to return a row that is expired at `now` (an invariant violation). The response is `500 INTERNAL_ERROR` with the envelope, **no `Set-Cookie`**, and never `401`; the log line contains the error class only |
| S11f | **Renewal path (step 5).** A session older than 5 minutes: (a) the test deletes the row between the read and the renewal: zero rows, re-read finds nothing, `401` with the clearing `Set-Cookie` (D22 option (a); none under (b)); (b) the test renews the row first: zero rows, re-read finds it, the request continues, no `Set-Cookie`; (c) the test renews it again after the re-read: the request still continues. No sleeps; every interleaving is driven through the test seam |
| S12 | **Real PostgreSQL interleaving, no seam (8.2).** Runs the real app against `formline_test` and a second, separate database connection created with the direct `pg` dependency (`server/package.json:30`, `@types/pg` at `:43`; no new dependency). **Clock rule:** every timestamp the test writes is a JavaScript `Date` computed in the test process relative to the app's clock (the test and the app run in one Node process, so they share it), never SQL `now()`, and with margins of **minutes or hours, never seconds** (expired rows are 25 hours old; a value that must not match the renewal predicate is between 0 and 5 minutes before the app's `now`, never in the future, for example one minute old; a session that must be renewable is at least 10 minutes old), so no clock difference can turn a renewal into an apparent expiry. **Premise check:** the test first runs `SHOW transaction_isolation` on the app's own database connection and asserts `read committed`, so the isolation level the argument needs is visible, not assumed. (a) **Renewal wins.** Create a session whose `lastSeenAt` is older than 24 hours. On connection B: `BEGIN`, then `UPDATE "Session" SET "lastSeenAt" = <recent> WHERE id = <id>`, **not committed**. Send `GET /api/auth/me` without awaiting it. The request's read is not blocked by B's uncommitted write (PostgreSQL MVCC), so it sees the old, idle-expired row, and its state-based delete then **waits on B's row lock**. The test detects the wait without sleeping: poll `pg_stat_activity` (a backend running a `DELETE` on `"Session"` with `wait_event_type = 'Lock'`) with a bounded timeout, failing the test on timeout. Then `COMMIT` on B and await the response: **`200`**, no `Set-Cookie`, and the `Session` row exists with B's `lastSeenAt`. (b) **Deletion wins.** Same setup, but B deletes the row and commits: `401` (cookie handling per D22), row gone. (c) **Renewal path (step 5).** A session 10 minutes old; B uncommitted-updates `lastSeenAt` to a value **between 0 and 5 minutes before `now`** (so it cannot match the renewal predicate and is never in the future); the request's renewal `updateMany` waits, B commits, the renewal matches zero rows after re-evaluation, the re-read finds the row, the request answers `200`. (d) **Statement shape.** With query-event logging enabled on the Prisma client used by the app in (a), exactly one `DELETE` statement against `"Session"` is issued, and its `WHERE` clause contains both the `expiresAt` and the `lastSeenAt` predicates (no select-then-delete by `id`). (e) **Update statement shape and no overwrite.** In the renewal interleaving of (c), with query-event logging on, exactly one `UPDATE` against `"Session"` is issued by the request's step 5, and its `WHERE` clause contains the `lastSeenAt` (both bounds) and `expiresAt` predicates (no select-then-update by `id`). Connection B sets a **distinguishable** recent `lastSeenAt` (for example the test's current time minus one minute, so it is within 5 minutes and cannot match the renewal predicate, and it differs from any `now` the request could write); after B commits and the request resumes, the row still holds **B's exact value** and not the request's `now`, the request answers `200`, and there is no `Set-Cookie`. This proves the renewal cannot overwrite a newer `lastSeenAt` with an older one. If (d) or (e) fails, the 8.2 argument does not hold as written and the plan must be revised before implementation continues. (The `SHOW transaction_isolation` premise check runs through the app's own Prisma client with `$queryRaw`.) Every case rolls back or commits B in a `finally` and deletes its test rows; the test needs only the Postgres service CI already provides (`.github/workflows/ci.yml:23-39`) |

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
| F4a | **Malformed percent-encoding never becomes a `500`.** `GET /api/%E0%A4%A` returns the `404 NOT_FOUND` envelope, and so does `POST /api/%E0%A4%A` with the guard headers. The router decodes only path **parameters**, and Module 3 has none (4.3), so no `URIError` can be raised; this row backs that claim with an observation. The same request path with the static handler mounted is J1a |
| F5 | **Strict classification (4.3).** A route that throws a plain object `{ status: 418 }`, an `Error` with `statusCode: 400`, a library-style error with an unlisted `type`, a bare `new URIError()`, and an application-created `URIError` that carries `status = 400` each produce `500 INTERNAL_ERROR`, never the thrown status (Module 3 maps no `URIError`; 4.3) |
| F5a | **Real parser inputs, one request each against an auth route, with the exact status and code from the 4.3 table:** oversized body (`entity.too.large`) `413 PAYLOAD_TOO_LARGE`; malformed JSON `400 BAD_REQUEST`; a body shorter than its `Content-Length` (`request.size.invalid`) `400 BAD_REQUEST`; a connection aborted mid-body (`request.aborted`) has **no response to observe** because the client is gone, so that case asserts only that the server does not crash, answers the next request normally, and logs no `500`; `Content-Type: application/json; charset=iso-8859-1` (rejected because the JSON parser accepts only `utf-*`, `types/json.js:56`) `415 UNSUPPORTED_MEDIA_TYPE`; `Content-Encoding: compress` (or any unknown value) `415 UNSUPPORTED_MEDIA_TYPE`; `Content-Encoding: gzip` with bytes that are not gzip `400 BAD_REQUEST`; each body is the exact envelope, no stack trace. **No client-supplied input in this row returns `500`** |
| F5b | The unknown-parser-error path: a stubbed parser that passes an error with an unlisted `type` and a 5xx status to `next` gives `500 INTERNAL_ERROR`, and the log line contains the error class only |
| F6 | **Health exemption.** `GET /api/health` with a failing database still returns exactly `{ "status": "error", "database": "down" }` with `503` (the existing `app.test.ts` assertions stay unchanged), while every other `4xx`/`5xx` body in this matrix uses the envelope |

**G. Process and CORS configuration**

| ID | Assertion |
| --- | --- |
| G1 | **Slice 4.** Production startup without an explicit `CLIENT_ORIGIN` fails (if D10 option 3); with it set, the Origin guard accepts that origin only. `docker-compose.yml` and `render.yaml` are checked to set it (file read in review) |
| G2 | `trust proxy` remains `1` in production and `false` locally (existing test stays) |

**H. Helper reuse**

| ID | Assertion |
| --- | --- |
| H1 | Source check, five conditions. (1) Module 3 code has **no `argon2` import**. (2) It performs **no hashing or verification of its own**: every hash goes through `hashPassword` and every check through `verifyPassword` from `password.ts`. (3) `hashPassword` and `verifyPassword` **keep their existing NFC behavior** (`password.ts:22`, `:31`); Module 3 does not alter or duplicate it. (4) The password-policy checks (length in code points, blocklist) get their NFC-normalized value from the mechanism chosen in D21, because `SPEC.md` line 282 requires NFC "before length check, blocklist check, hashing, and verification". (5) There is **one** NFC implementation in the code base after the change: with D21 option 2 the helper and the policy checks share one exported function; with option 1 the policy module holds the only extra `.normalize("NFC")` call, and the owner has confirmed that this is not the "copy NFC" that line 134 forbids. A grep for `normalize("NFC")` in `server/src` lists exactly the call sites D21 allows |

**I. Client (D15)**

| ID | Assertion |
| --- | --- |
| I1 | Typecheck, lint and production build pass (CI) |
| I2 | Manual browser script (owner): sign-in at `/login` shows the generic error on `401` and the URL stays `/login`; **Use Demo Account** fills both fields and does not navigate; `/dashboard` while signed out redirects to `/login`; **opening `/register` in a fresh signed-out tab stays on `/register`**; **a new registration ends on `/dashboard` showing the new user, with no further `/api/auth/me` call needed (DevTools Network), and a reload keeps the session**; signed in, reload keeps the session; Logout returns to `/login` and `/dashboard` then redirects; session revocation (delete the row in `psql`) leads to `/login` on the next navigation (idle and absolute expiry are covered by the server tests, not by this browser step); register page shows **At least 15 characters**; **confirm and toggle (D23)**: a mismatched **Confirm password** shows **Passwords do not match.** after submit and sends no request (DevTools Network); after that failed submit, editing the first password (or the confirm field) updates the message and it clears once the values match; matching values register normally, the toggle reveals and hides both fields and does not submit the form, and a password manager can fill both fields |
| I3 | Automated client tests (recommended D15: add the supported runner): `AuthService` initialization (`/me` 200 sets the user, 401 sets `null` with no redirect, network error sets the error state); register and login success hand the returned user to `AuthService` and navigate to `/dashboard`; the interceptor sends `X-Formline-Request: 1` on mutating methods only and `withCredentials` on all; the interceptor on `401` clears state and navigates to `/login` **except** for `POST /api/auth/login` and the flagged startup `GET /api/auth/me`; **a signed-out visitor who loads `/register` (and `/login`) directly stays on that URL after initialization (`/me` answers `401`, no navigation)**; the auth guard waits for initialization and redirects a signed-out user from `/dashboard`; the login page shows the generic message on `401` and stays on `/login`; **register confirm and toggle (D23)**: the mismatch message is absent before the first submit, and a mismatched submit shows it and makes no HTTP call; matching values call the API once with a body of exactly `{ name, email, password }` (no confirm key); editing either field re-evaluates the mismatch; the toggle switches both inputs between `password` and `text`, is `type="button"`, starts hidden, does not submit, and its accessible name changes from **Show password** to **Hide password** and back when toggled; both inputs carry `autocomplete="new-password"` |

**J. Image and CSP**

| ID | Assertion |
| --- | --- |
| J1 | `docker build` succeeds; the image contains the Angular `index.html` and the hashed assets; `GET /` returns it; an unknown non-API path returns `index.html`; an unknown `/api/x` returns the JSON `404` |
| J1a | **Malformed percent-encoding with the static handler and SPA fallback mounted (slice 4, the handlers that decode paths).** `GET /api/%E0%A4%A` still returns the JSON `404` envelope, not `500` and not `index.html`; `GET /%E0%A4%A` (a non-API path) does not return `500` (expected: `serve-static` passes its decode `4xx` on to the next middleware, 4.3, and the SPA fallback then answers `index.html`; if the observed result differs, the plan decides the intended status before implementation) |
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
| Cookie clearing | Logout clears the cookie with attributes the browser accepts (including the `__Host-` form). An expired-session `401` clears it only if the owner chooses D22 option (a) |
| Local browser cookie auth | Register, reload, logout work in a real browser through the documented development setup |
| Static serving and SPA fallback | Built Angular served by Express; `/api` never falls back to `index.html` |
| Hostname rule | The documented `localhost` rule is recorded, including the observed refusal on `127.0.0.1` |
| Atomic registration | If creating the first session fails, no `User` row remains and a retry succeeds (A10) |
| Pair limiter isolation | With the IP limit raised and the pair limit lowered, the pair key alone returns `429` while a different email from the same IP does not (C2) |
| Session renewal race | A stale expiry read neither deletes nor signs out a session renewed in the meantime: `200`, no clearing `Set-Cookie` (S11); a concurrently deleted session still gets `401` with the clearing cookie (S11b); no interleaving turns into a false `401` (S11d to S11f); the same holds against real PostgreSQL with two connections (S12) |
| Signed-out cold load | A signed-out visitor who opens `/register` or `/login` directly stays there (the startup `/me` `401` does not redirect) |
| Error classification | An unlisted `status`/`statusCode` or parser `type` on a thrown error produces the `500` envelope (F5); health keeps its own `503` body (F6) |
| Production origin configuration | Production refuses to start without an explicit `CLIENT_ORIGIN`; Compose and Render set it (G1) |

### 13.4 CI and verification requirements

- The existing CI job `verify` runs, for the **server**: typecheck, lint, test, build, `prisma migrate deploy`, the seed test and `npm audit`; for the **client**: typecheck, lint, build and `npm audit` only; plus a `docker build` (`.github/workflows/ci.yml:63-150`). **There is no client test step**, and the client `test` script is an echo (`client/package.json:12`). Server-side slices need no workflow change. **If D15 (client test runner) is approved, the client tests never run in CI until `ci.yml` gains a `Test client` step** (`working-directory: client`, `run: npm test`) next to `Build client`. That is a workflow change and needs its own named owner approval (gate 3 above); without it the I3 tests would be local-only and must not be described as CI-enforced.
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
7. **Partial registration and session-expiry races** if the atomic write (5.2) and the conditional delete (8.2) are implemented differently from this plan. Tests A10, S11 to S11f and S12 (the real two-connection test) are the guard.
8. **New client dependencies (D14, D15)**: the router and, if approved, a test runner and DOM library.
9. **Production migration delivery and ordering (D16)**: Render's pre-deploy command is unavailable on the current plan, and Render's default deploys on every commit, so a migration job alone does not run first. The deploy has no safe migration path until the owner chooses one and `render.yaml` is set per 11.5. A skipped check counts as passed on Render.
10. **Demo email squatting on an unseeded database (D7).**
11. **Envelope churn** touches four existing assertions; reviewable but visible.

## 15. Decision register

Statuses: **Recommendation** (agent proposal, not approved), **Open** (no recommendation made because it is product intent), **Locked** (an existing owner decision recorded elsewhere, cited in the row; not reopened by this plan), **Approved** (the owner's own decision, recorded in 15.1). Only the owner's own decision moves a row to Approved.

### 15.1 Owner approvals (recorded 2026-12-21, given in chat by the owner)

The owner approved the decisions below and authorized implementation of Module 3 slices 1 to 4 against them. The owner told the reviewers not to enforce the commit-hash prerequisite; no commit hash was supplied with the approval (the branch base is `a4ce2a6`). Where this list differs from the recommendation text in a row below, **this list wins**. The authorization covers the file changes the plan names for those slices under these decisions (including `@angular/router` and the client test devDependencies, the `Test client` step in `.github/workflows/ci.yml`, the additive `server/src/password.ts` export, and slice 4's `Dockerfile`, `docker-compose.yml`, `render.yaml` and `env.ts` edits for static serving and the D10 origin). It does **not** cover D16 (production migration delivery, the deploy workflow, `autoDeployTrigger`) or the D20 benchmark threshold, which stay Milestone 4 decisions.

| ID | Approved choice |
| --- | --- |
| D1 | Option B nested envelope `{ error: { code, message, details? } }`. `415 UNSUPPORTED_MEDIA_TYPE` for an unsupported charset or `Content-Encoding`. **Request id: yes, header only.** The server generates a UUID per request, sends it as `X-Request-Id` on API responses, and includes it in server log lines; any client-supplied id is ignored. It is **not** in any response body, so the B2 and C4 byte-identical-body assertions hold |
| D2 | No minimum at login, maximum 128 code points |
| D3 | Accept valid legacy hashes, no rehash now; login never gates on `isLockedFormatHash` |
| D4 | (a) dummy verify after a throwing verify, best effort. (b) At login, delete the session the browser already holds, as cleanup of the replaced row (the new token issued at login is what prevents fixation) |
| D5 | Register fields: name, email, password |
| D6 | **A short curated list written for Formline**, committed in the repository: realistic passwords of 15 or more characters (repeated common words, number and keyboard runs, password-style phrases, Formline and demo variants). Exact match of the whole password after NFC normalization (D21), case-insensitive. A public most-common list is not used: the SecLists `10k-most-common.txt` list was fetched and has no entry of 15 or more characters, so it would never match under the 15-character minimum |
| D7 | Reserve `demo@formline.app` at register (`409`), tied to the canonical demo account only |
| D8 | Logout without a valid session: `204`, clear the cookie |
| D9 | `Max-Age` 7 days, set at login **and register** (both create a session), never refreshed |
| D10 | Reuse `CLIENT_ORIGIN`, required in production (fail-fast), with the Compose and Render values in slice 4 |
| D11 | Angular dev proxy |
| D12 | Accept and document the HTTP Compose limitation; no switch that drops `Secure` |
| D13 | Same-site scripts, inline styles allowed, verified against the built output |
| D14 | `@angular/router` yes, `@angular/forms` no |
| D15 | Add the client test runner, and the `Test client` CI step |
| D17 | No `Session(userId)` index now |
| D18 | `Cache-Control: no-store` on `/api`. No CI image smoke step |
| D19 | One PR for the module |
| D20 | The plan's counting rule (9.2): per-IP counts `400`, `401`, `413`, `415`, `429` (a pair-generated `429` included); per-pair counts `401` only; `5xx` counts for neither login limiter; register counts every attempt. Follow the spec for load and benchmark in Milestone 4 |
| D21 | Option 2: additive normalization export from `password.ts`, nothing broader |
| D22 | Option (b): `requireAuth` never clears the cookie on a `401`; logout always clears it |
| D23 | Register page typo protection. Feature and these docs approved by the owner in chat on 2026-12-21 ("docs OK"). Client code and tests are written (`register.page.ts`, `form-dom.ts`, `error-messages.ts`, `pages.spec.ts`) and verified by the owner's client run on 2026-12-21, after the Edge reveal-hiding, `spellcheck="false"`/`autocapitalize="none"` and `pr-11` hardening: `typecheck` built, `lint` clean, `npm test` 62 tests passed (3 files, 7 of them new for D23), `npm run build` built (main 250.82 kB raw), and `docker compose up -d --build app` rebuilt the app image. The Edge reveal-hiding and the spellcheck attributes have no automated test; the reveal-hiding was checked in Edge by the agent (below), spellcheck behaviour is unverified. Earlier agent check on the Compose app before that hardening (Cursor browser, Chromium): the eye icon renders inside the Password field and reveals both fields (icon switches to eye-slash, name to "Hide password"); a mismatched submit shows "Passwords do not match." on the confirm field, marks it invalid, focuses it and made no `/api/auth/register` request (only the initial `/api/auth/me`). Agent walkthrough in Microsoft Edge on 2026-12-21 (Computer Use, owner-authorized, signed-out Edge profile, throwaway account `edge.tester1@example.com`, typed by hand): one eye only on Password and no native Edge reveal control on either field; a mismatched submit showed "Passwords do not match." on Confirm; editing the first password to match cleared the message; the eye revealed both fields; a real registration ended on `/dashboard` showing the new user; Edge offered to save the password, and on `/login` Edge autofilled both fields and Sign in worked; Logout then browser Back left the signed-out `/login` page with no dashboard content and no stale error (`document.title` read "Sign in - Formline"; the tab strip briefly showed the old title). Console with DevTools open before reload of `/register`: only the expected `401` on `GET /api/auth/me` and no CSP violation. Not verified: the owner's own password manager (Edge here had no saved credentials before the test) and Edge's spellcheck behaviour. A **Confirm password** field checked in the browser only (API body and server contract unchanged) and **one** show/hide toggle for both password fields; message `Passwords do not match.`, shown after submit; details in section 10 (Register page). Client only. Not changed: password rules (no composition rules), the register limit of 5 per hour, the Login page, and the empty `/dashboard` shell (the shell is empty on purpose until Milestone 3 of `SPEC.md`) |
| S12 | Kept as written (13.2) |

**Which decisions gate what.** Module 3 implementation (slices 1 to 4) needs D1 to D15, D17 to D19, D21, D22 and **the D20 counting rule** decided. **D16 (migration delivery) and the D20 benchmark threshold are Milestone 4 deployment gates, not Module 3 implementation gates** (11.1, 9.2). D4(c) is Locked.

| ID | Decision | Options | Recommendation | Status |
| --- | --- | --- | --- | --- |
| D1 | Error envelope shape and request id, and the status for an unsupported request charset or `Content-Encoding` on an auth body | A flat string with extras, B nested object, C problem+json; request id yes or no; `415 UNSUPPORTED_MEDIA_TYPE` (not in the `SPEC.md` status table) or `400 BAD_REQUEST` | B, no request id; `415` (4.3, 4.4) so no client input produces a `500` | Recommendation |
| D2 | Login password validation (no minimum, maximum 128 code points) | with or without a minimum at login | No minimum, keep maximum | Recommendation |
| D3 | Legacy valid hash handling | accept, accept and rehash, reject | Accept, no rehash now; rehash with the first parameter change | Recommendation |
| D4 | (a) Dummy verify after a throwing verify (best-effort timing, 5.5); (b) delete the incoming session at login | yes or no for each | (a) yes, with the documented limits; (b) yes | Recommendation for (a) and (b) |
| D4(c) | A throw from `verifyPassword` at login (including on a locked-format hash) is the generic `401`, never a `500`; a database failure stays `500` | Existing contract: `M1-verification.md` carry-forward "Module 3, malformed stored hash" and `M1-module-2-plan.md` lines 79-107 and 118 (6.4) | Keep. Not reopened by this plan | **Locked** |
| D5 | Register fields (`User.name` is required, `SPEC.md` silent) | name, email, password; or derive name from the email local part; or other | **No recommendation from the plan** (product wording and layout) | Open |
| D6 | Blocklist source, size, case handling | public list (license check) versus a short curated list; case-insensitive or exact | Entries of 15+ characters only; case-insensitive match; source chosen by the owner | Open (source) / Recommendation (rest) |
| D7 | Treat `demo@formline.app` as reserved at register (`409`) | yes or no | Yes | Recommendation |
| D8 | Logout without a valid session | `204` and clear the cookie, or `401` | `204`, idempotent | Recommendation |
| D9 | Cookie lifetime | session cookie, or `Max-Age` 7 days | 7 days, set at login only | Recommendation |
| D10 | Expected origin in production, and where its configuration lands | derive from Host, new env var, reuse `CLIENT_ORIGIN` with fail-fast | Reuse `CLIENT_ORIGIN`, required in production; fail-fast, Compose (`http://localhost:3000`) and Render values all in slice 4 | Recommendation |
| D11 | Local development transport | A proxy, B direct CORS | A, B as fallback | Recommendation |
| D12 | Compose (HTTP) and the `__Host-` cookie | accept and document, drop `Secure` via a switch, local HTTPS | Accept and document; no switch | Recommendation |
| D13 | CSP shape | 1 self scripts plus unsafe-inline styles, 2 autoCsp, 3 nonce | 1, with `inlineCritical: false` | Recommendation |
| D14 | New client dependencies | `@angular/router` yes/no; `@angular/forms` yes/no | Router yes, forms no | Recommendation |
| D15 | Client tests | no runner (manual script only), or add the Angular `unit-test` builder with `vitest` and a DOM library as pinned devDependencies | **Add the runner.** The `SPEC.md` rule that a login `401` does not use the signed-out redirect, the auth guard and the initialization states are exactly where regressions hide, and they cannot be asserted in CI by manual steps. Cost: two or three exact-pinned devDependencies (`vitest`, one of `happy-dom` or `jsdom`; the builder's `vitest` peer range is `^4.0.8 \|\| ^5.0.0`, 2.5) and a client `test` target. Exact versions are chosen and verified in the slice. Manual browser steps (I2) remain for the cookie and CSP behavior tests cannot see. **Approving D15 also requires a `.github/workflows/ci.yml` change** (a `Test client` step; today CI has no client test step, 13.4), which needs its own named approval; without it the client tests would not run in CI | Recommendation |
| D16 | Production migration delivery | section 11.3 options A to E | **Deployment gate (Milestone 4), not a Module 3 implementation gate.** A is unavailable on the free plan (verified); recommended is C (CI/CD job with a protected secret), B as the alternative, D only as an explicit owner choice; E rejected. **Any automated option must also satisfy the Render ordering requirement of 11.5.** Recommended pattern: `autoDeployTrigger: off` and one serialized workflow that checks the commit is still the branch head, reconciles Render's own deploy state (an interrupted earlier run must not lead to a second migration while a deploy is still running), migrates, then deploys that exact commit and waits for it to finish. Residual risks the owner accepts or rejects with this decision: dashboard deploy, rollback or restart actions bypass the workflow (11.5), and a lost run needs the manual trigger. The `checksPass` pattern is an alternative that is not acceptable until stale-commit behavior is demonstrated. Either changes `render.yaml` and adds a workflow file, each needing a named approval | Recommendation |
| D17 | `Session(userId)` index | add now, or later | Not now, so no schema change | Recommendation |
| D18 | Small items: `Cache-Control: no-store` on `/api`; optional CI image smoke step | include or not | Include the header; the CI step only with a named approval | Recommendation |
| D19 | PR granularity | one PR for the module, or one per slice | One PR (as Modules 1 and 2) | Recommendation |
| D20 | Resource control for password verification, and which statuses each limiter counts. Verified (2.3, 9.2): in-flight requests count against the per-IP limit, so one IP is capped at about 10 concurrent logins; sequential successful logins and many-IP concurrency are not capped. **Counting interpretation in 9.2** (`SPEC.md` lines 321-322): the per-IP login budget counts exactly `400`, `401`, `413`, `415` and `429` (a pair-generated `429` included) and refunds everything else, the pair budget counts `401` only, `5xx` consume neither login budget, the register budget counts every attempt. The owner may reverse this | (a) accept per `SPEC.md` and benchmark in Milestone 4; (b) add a process-wide cap on concurrent password verifications (a small semaphore; excess requests wait or get `429`); (c) add an all-attempts limiter (this changes `SPEC.md` "Successful logins do not count" and needs owner approval) | (a) for Module 3 as the locked spec says, plus a **required Milestone 4 benchmark on the deploy host** with a pass threshold the owner sets before production exposure (for example: a burst of N concurrent successful logins completes without an out-of-memory restart and with login latency under a stated bound; the owner chooses N and the bound). Revisit (b) if the benchmark fails. **The counting interpretation is needed for Module 3 (slice 2); the benchmark threshold is a Milestone 4 gate** | Recommendation (counting) / Open (threshold) |
| D21 | Where NFC normalization lives for the password length and blocklist checks (3, item 12; `SPEC.md` lines 134, 282, 287) | (1) one `.normalize("NFC")` call in the Module 3 password-policy module, used only to feed the length and blocklist checks; hashing and verification stay inside the helper. (2) An additive export from `server/src/password.ts` (for example `normalizePassword`) that the helper itself and the policy checks both use, so NFC has one implementation; this edits a Module 2 file. (3) Another approach chosen by the owner | **(2)** keeps a single NFC implementation and matches "the helper owns Unicode NFC normalization" (`SPEC.md` line 287), but it modifies a Module 2 file and needs the owner's explicit authorization; (1) needs no Module 2 change, but it is a second NFC call site and the owner must confirm it is not what line 134 means by "copy NFC". The plan does not choose between them as a fact | Open (owner reading of `SPEC.md` lines 134 and 287) |
| D22 | Whether `requireAuth` clears the session cookie when it answers `401` for a session it found expired, idle or already deleted (8.2). `SPEC.md` requires clearing only on logout (line 299) and says expired sessions are deleted "when they are encountered" (line 300); clearing on `401` is this plan's own addition | (a) clear the cookie on those `401` responses (current plan text). Risk: a delayed `401` from one tab can wipe the new cookie a second tab just received after logging in. (b) never clear on a `401` from `requireAuth`; the server row is gone, so the stale cookie authenticates nothing, it expires by its own `Max-Age` or is replaced by the next login, and the race disappears. Logout still clears. Tests S2, S11b, S11c, S11f and S12(b) assert the absence of `Set-Cookie`, and the 13.3 row "Cookie clearing" covers logout only | **(b)** removes a class of race without new session infrastructure, at the cost of a harmless stale cookie being sent until it expires. This is a product and security-behavior choice, so it is the owner's | Recommendation |

Not decided here and not decidable by the agent: any change to `SPEC.md`, the CI workflow, the Dockerfile, `render.yaml`, new dependencies, and the register field set (D5).

## 16. Doc delta, learning resources and plain-language summary

**Doc delta.** One new file (this document). No other file was changed. `SPEC.md`, `M1-verification.md`, the Module 2 plan and all rules are untouched. Appendix A quotes the `SPEC.md` lines this plan relies on.

**Plain-language summary.** Module 3 makes sign-in real. The server gets one consistent error format, then register, login, logout and "who am I" routes backed by database sessions in an `HttpOnly` cookie, with Origin and header checks and rate limits. Login uses the existing password helper, accepts any valid Argon2 hash (it does not reuse the demo seed's strict format check), and turns any hash failure into the same generic `401`. The browser gets Login, Register and a protected Dashboard shell. The Docker image gains the Angular build and a CSP. Local development uses `localhost` only, through an Angular dev proxy. Production migrations are a separate owner decision that does not block this module.

**Alternatives rejected:** running migrations at app start (races, missing tooling); CSRF tokens (redundant with the spec's layers); gating login on `isLockedFormatHash` (locks out valid legacy accounts); a `Session(userId)` index now (no query needs it yet); an environment switch to drop `Secure` in production (weakens production for local convenience).

**Learning resources** (for the owner to read; not verified here): MDN on `Set-Cookie` and the `__Host-` prefix, MDN on `SameSite` and "same-site versus same-origin", OWASP Cheat Sheets on Session Management, CSRF Prevention and Password Storage, the Prisma Migrate "deploy to production" guide, the Angular guides on `HttpClient` interceptors and on Content Security Policy, and the `express-rate-limit` configuration reference.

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
- Line 282: "Normalize with Unicode NFC before length check, blocklist check, hashing, and verification"
- Line 287: "Milestone 1 module 2 writes one shared password helper. It owns Unicode NFC normalization, Argon2id hashing with the locked parameters, and password verification. Seed, register, login, and dummy unknown-email verification use that helper. Later modules import it. They do not copy NFC, hashing, or verification. Password length checks and the common-password blocklist stay separate authentication policy checks."
- Line 289: "If the email is unknown at login, still run a dummy Argon2 verify"

**Sessions (lines 294-311)**

- Line 294: "Opaque server-side sessions stored in Postgres"
- Line 300: "Auth checks reject expired or idle sessions and delete those session rows when they are encountered"
- Line 302: "`401` responses send no `WWW-Authenticate` header. This is a known deviation from RFC 9110, accepted because sessions use cookies, no registered cookie authentication scheme exists, a Bearer challenge would be misleading, and a `Basic` challenge can make browsers show a login dialog."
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
