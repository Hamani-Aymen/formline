# Audit coverage matrix

**Date:** 2026-12-21
**Type:** audit record. Read-only review plus owner-pasted command output.
**Use:** a record, not a work list. Module 3 does not consume the open items here; only the items named in `docs/ai/M1-module-3-remediation-plan.md` are in scope. Row counts are counts of register entries, not of unique defects, and are not to be quoted as audit results.
**Not in this file:** no remediation plan, no execution order, no fix instructions. Dispositions only cite where an owner document already recorded a decision.
**Scope:** `server/`, `client/`, root infrastructure, `SPEC.md`, `PRINCIPLES.md`, `ADR-001`, and `docs/ai/M1-module-3-remediation-plan.md`.

## 1. How to read this file

### 1.1 Control status

| Status | Meaning |
| ------ | ------- |
| Pass | Control met. Evidence cited. |
| Partial | Some of the control is met or some parts were checked. |
| Fail | A defect was confirmed from the code or from observed output. |
| Gap | The control does not exist in the repository yet. |
| Not assessed | Nothing was read or observed for this control. |
| N/A | The control does not apply to the current product. |

### 1.2 Evidence codes

| Code | Meaning |
| ---- | ------- |
| R | Read in the repository by the auditor (path cited). |
| O | Output pasted by the owner from a command the owner ran. The auditor ran nothing. |
| S | Stated in `SPEC.md` or another document. Not verified against code. |
| W | External standard or reference (section 9). |

### 1.3 Disposition (findings register only)

| Disposition | Meaning |
| ----------- | ------- |
| Tracked | Already in `docs/ai/M1-module-3-remediation-plan.md` (plan item cited). |
| Deferred | Owner document puts it in a later milestone (source cited). |
| Accepted | A locked SPEC rule or recorded owner decision covers it. |
| Declined | The remediation plan section 7 lists it as not adopted. |
| Pending | Needs an owner decision that is not recorded yet. |
| Open | Not recorded in any owner document. |

### 1.4 Severity

High: affects deploy readiness, security, or data integrity. Medium: affects correctness, operability or maintainability on the next modules. Low: hygiene or minor risk. These are the auditor's labels, not owner decisions.

### 1.5 Limits of this audit

- No command was run by the auditor. Rows with code O come from the owner's terminal output.
- ASVS chapter names in section 5 are written from the auditor's knowledge of ASVS 5.0, not from the standard text. The OWASP Top 10:2025 and API Top 10:2023 names come from the sources in section 9.
- Product decisions are not assumed. Where intent is unclear the finding is `Pending`.
- ISO 25010, ASVS and the production readiness checklist were used as scope maps only. This is not a certification against any of them.

## 2. Evidence log

### 2.1 Observed (code O)

| ID | Check | Result | Notes |
| -- | ----- | ------ | ----- |
| EV-01 | Server `npm run typecheck` | Pass | `prisma generate` then `tsc --noEmit`, no errors printed |
| EV-02 | Server `npm run lint` | Pass | No output |
| EV-03 | Server `npm test` | Pass | 16 files passed, 1 skipped. 176 tests passed, 1 skipped. About 29 s. Vitest 5.1.2 |
| EV-04 | Server `npm audit` | Pass | 0 vulnerabilities |
| EV-05 | Client `npm run typecheck`, which runs `ng build --configuration development` (a development build, not an independent TypeScript-only check) | Pass | Initial bundle 1.47 MB raw (unoptimized development build) |
| EV-06 | Client `npm run lint` | Pass with warning | Node warning `MODULE_TYPELESS_PACKAGE_JSON` for `client/eslint.config.js` (tracked as F19: rename to `.mjs`, needs owner OK) |
| EV-07 | Client `npm test` | Pass | 2 files, 17 tests (11 in `auth.spec.ts`, 6 in `pages.spec.ts`) |
| EV-08 | Client `npm audit` | Pass | 0 vulnerabilities |
| EV-09 | Server `npx knip` | Findings | 1 unused file (`prisma7.config.ts`, loaded by the Prisma CLI, see N-04), 18 unused exports, 4 unused exported types |
| EV-10 | Client `npx knip` | Findings | Unused export `CLIENT_HEADER` (`auth.interceptor.ts:7`), unused type `FieldIssue` (`api-types.ts:9`) |
| EV-11 | Server `npx madge --circular` | 8 cycles | All 8 paths are inside `generated/prisma` (generated code). No first-party cycle appears in the output |
| EV-12 | Client `npx madge --circular` | Pass | 14 files, no cycle, 3 warnings (content not shown) |
| EV-13 | Server `npx jscpd src` | 1.89% duplicated | 43 files, 5511 lines, 12 clones, 104 duplicated lines. Every clone involves a test file. Two clones pair `seed/fixtures.ts:60-68` with test code. No clone between two production files |
| EV-14 | Client `npx jscpd src` | 2.91% duplicated | 14 files, 826 lines, 3 clones, 24 duplicated lines. One clone pairs `login.page.ts` with `register.page.ts` (two blocks of 9 lines each, submit and state handling). One is inside `pages.spec.ts` |

### 2.2 Not observed

| ID | Check | Status |
| -- | ----- | ------ |
| EV-20 | `seed-fresh-db.test.ts` result | Not assessed. Skipped locally by design. CI is the only run path. |
| EV-21 | CI result on the current branch head | Not assessed. The remediation plan section 9 records that no runs were found. |
| EV-22 | Production client build size and budgets | Not assessed (`angular.json` has no `budgets` section: R) |
| EV-23 | Test coverage figures | Not assessed |
| EV-24 | Mutation testing | Not assessed |
| EV-25 | Docker image build, image scan, SBOM | Not assessed |
| EV-26 | Running app in a browser (flows, console, CSP reports, responsive layout) | Not assessed |
| EV-27 | Automated accessibility scan, Lighthouse | Not assessed |
| EV-28 | Load test, memory profile, `EXPLAIN` plans | Not assessed |
| EV-29 | Git history review and secret scan output | Not assessed (CI runs gitleaks, output unseen) |
| EV-30 | DAST, fuzzing, penetration test | Not assessed |
| EV-31 | SonarQube or other static analyzer | Not assessed |

### 2.3 Scope ledger

**Read in full or in the relevant part (R):** server `src/app.ts`, `env.ts`, `index.ts`, `db.ts`, `guards.ts`, `json-body.ts`, `error-handler.ts`, `api-error.ts`, `request-id.ts`, `password.ts`, `auth/routes.ts`, `auth/session.ts`, `auth/cookies.ts`, `auth/rate-limits.ts`, `auth/require-auth.ts`, `auth/schemas.ts`, `auth/password-policy.ts`, `seed/run-seed.ts`, `seed/seed-transaction.ts`, `seed/stale-retry.ts`, `seed/errors.ts`, first 80 lines of `seed/fixtures.ts`, `prisma/seed.ts`, `prisma/schema.prisma`, the init migration, `prisma7.config.ts`, `testing/test-database.ts`, `testing/reset-test-database.ts`, `auth/auth.test.ts`, `app.test.ts`, `static.test.ts`, first 40 lines of `form-slug.test.ts`, `eslint.config.js` (both), both `package.json`, `tsconfig.json` (both), `vitest.config.ts`, `angular.json`, `proxy.conf.json`. Client: all files under `src/app` except specs and `api-types.ts` (read), plus `main.ts`, `index.html`, `styles.css`. Root: `Dockerfile`, `.dockerignore`, `.gitignore`, `.env.example`, `docker-compose.yml`, `render.yaml`, `ci.yml`, `dependabot.yml`, `SPEC.md`, `PRINCIPLES.md`, `ADR-001`, `M1-module-3-remediation-plan.md`.

**Not read:**

| Area | Files |
| ---- | ----- |
| Docs | `docs/ai/DOCS-FIRST-WORKFLOW.md`, `M1-verification.md`, `M1-module-2-plan.md`, `M1-module-3-plan.md` (searched by pattern only), `SECURITY.md`, `LICENSE`, `.github/pull_request_template.md`, `.github/rulesets/protect-main-and-develop.json` |
| Config | `server/.npmrc`, `client/.npmrc` (existence confirmed, contents not read), `.editorconfig`, `server/tsconfig.build.json`, `client/tsconfig.app.json`, `client/tsconfig.spec.json`, `client/.postcssrc.json`, both lockfiles |
| Server source | `auth/password-blocklist.ts`, `seed/fixtures.ts` after line 80, `testing/seed-harness.ts`, `generated/` |
| Server tests | `auth/session.test.ts`, `auth/password-policy.test.ts`, `env.test.ts`, `password.test.ts`, `argon2.test.ts`, `health.test.ts`, `form-slug.test.ts` after line 40, `testing/test-database.test.ts`, `seed/*.test.ts` (6 files) |
| Client tests | `auth.spec.ts`, `pages.spec.ts` |
| Git | commit history, branches, ruleset live state |

### 2.4 Errata (claims from earlier chat reports that were wrong or incomplete)

| Earlier claim | Correction |
| ------------- | ---------- |
| Client has 22 tests | 17 tests (EV-07). The earlier count included `describe` blocks. |
| No `engine-strict` | `server/.npmrc` and `client/.npmrc` exist. `SPEC.md` section 9 says they set `engine-strict=true`. Contents not read. |
| No pull request template | `.github/pull_request_template.md` exists. |
| `form-slug.test.ts` has no module | It tests the `FormSlug` triggers and CHECK directly through `pg`. No module is expected. |
| Missing migration path, proxy hops and README are defects | `SPEC.md` records them as open decisions or Milestone 4 work (see H1, H4, M10). |
| Unlimited successful logins is a code defect | It matches a locked SPEC rule (`SPEC.md` section 9). See H2. |

## 3. Quality pillars (ISO/IEC 25010:2023)

| ID | Pillar | Status | Basis | Related findings |
| -- | ------ | ------ | ----- | ---------------- |
| QP-01 | Functional suitability | Partial | Auth behavior read against SPEC and tests (R, O). No SPEC-to-code traceability matrix. | M1, M5 |
| QP-02 | Performance efficiency | Partial | Static review only. Nothing measured (EV-22, EV-28). | H2, M8, X2, D12, P1 |
| QP-03 | Compatibility | Not assessed | No browser or Node matrix reviewed | |
| QP-04 | Interaction capability (usability, accessibility) | Partial | Templates read. WCAG detail in section 3.1. | A1, A2, A6, M6, F1 |
| QP-05 | Reliability | Partial | Timeouts, shutdown and transactions read. No fault injection. | E3, E7, X3, X5, P2 |
| QP-06 | Security | Partial | Sections 5 to 7. No dynamic testing (EV-30). | see section 5 |
| QP-07 | Maintainability | Partial | Qualitative review plus EV-09 to EV-14. No complexity metrics. | D1 to D10, N-01 to N-07 |
| QP-08 | Flexibility and portability | Partial | Docker and Postgres coupling read. | D9, V1, P7 |
| QP-09 | Safety | N/A | | |

### 3.1 WCAG 2.2 criteria touched

| Criterion | Status | Basis |
| --------- | ------ | ----- |
| 2.4.2 Page titled | Fail | All routes share the title "Formline" (`index.html`, `app.routes.ts`). Tracked F18. |
| 2.4.7 Focus visible | Partial | Inputs use `outline-none` with a 1 px border color change (`login.page.ts`, `register.page.ts`). |
| 3.3.1 Error identification | Fail on login | Login renders only `errors().form` (`login.page.ts`). Field issues are not shown. Tracked F1. |
| 1.3.1 and 4.1.2 field and error association | Partial | Only the password help text uses `aria-describedby`. No `aria-invalid`. Tracked F18. |
| 4.1.3 Status messages | Partial | `role="alert"` is used for errors. Busy state has no live region. |
| All other criteria | Not assessed | No browser or scanner run (EV-26, EV-27) |

## 4. Findings register

IDs come from the audit chat reports so they can be cross-referenced. Plan references (F, T, Step, R-D, O, DV) point to `docs/ai/M1-module-3-remediation-plan.md`.

### 4.1 Release and deployment (H)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| H1 | No production migration path. `render.yaml` has no pre-deploy step and the image is not a validated migration runner. | `render.yaml`, `Dockerfile` L40-46, S: `SPEC.md` section 2 | High | Deferred (plan section 8, D16; `SPEC.md` section 2) |
| H2 | Successful logins never count against any limiter, so an account holder can loop logins. Each login costs an Argon2 verify and inserts a session. Nothing purges expired sessions and there is no per-user session cap. | `auth/rate-limits.ts` L37-40, `auth/routes.ts` L111-155, `auth/session.ts` | High | Accepted for the rate rule (`SPEC.md` section 9, plan section 7 "Cap successful logins"). Session purge: Deferred (plan section 8 "session cleanup"). A per-user session cap: Pending, not decided and not in the remediation plan |
| H3 | Missing indexes: `Session.userId`, `Session.expiresAt`, `Form.userId`. Later `Submission(formId, submittedAt)`. | `server/prisma/schema.prisma`, init migration | High | Declined for now (plan section 7: schema changes need a separate migration plan) |
| H4 | `TRUST_PROXY_HOPS=1` is fixed in `render.yaml`. The real hop count on Render is unverified. | `render.yaml`, S: `SPEC.md` section 10 | Medium | Deferred (plan section 8, Milestone 4 verification) |

### 4.2 Architecture (D)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| D1 | HTTP, rules and Prisma access are fused in `auth/routes.ts`. Only sessions have a port. | `auth/routes.ts` | High | Tracked (R-D1 Option B, Step 4) for `auth`. Other modules Deferred (plan section 8) |
| D2 | `password-policy.ts` imports `ApiError`, so a rule module depends on the HTTP error type. | `auth/password-policy.ts` L1 | Medium | Tracked (F15, Step 4) |
| D3 | No structural pattern yet enforcing owner-scoped access (404 for foreign resources). | `AGENTS.md` rule, no routes yet | High | Deferred (plan section 8: owner-scoped repository methods before Milestone 2) |
| D4 | Hidden coupling through `res.locals` and unchecked casts. | `auth/routes.ts` L45-50, `auth/require-auth.ts` | Medium | Tracked (F14, Step 4) |
| D5 | No transaction convention for application code. | no code | Medium | Deferred (plan section 8) |
| D6 | No field-type registry for nine field types. | `seed/fixtures.ts` (types only), no production code | High | Deferred (plan section 8) |
| D7 | No shared contract between client and server. Error codes, header name, limits and demo values are duplicated. | `client/.../api-types.ts`, `error-messages.ts`, `server/src/api-error.ts` | Medium | Open |
| D8 | Client is organized by file type (`auth/`, `pages/`), and `AuthService` mixes transport and state. | `client/src/app` | Medium | Open |
| D9 | Whole `Env` object is passed to modules that need two or three fields. Test seams share `AppOptions` with production options. | `app.ts`, `auth/*` | Low | Open |
| D10 | No architecture tests. `PRINCIPLES.md` item 6 asks for them. | no test found | Medium | Tracked in part (Step 4 adds an import-boundary lint rule for routes and rules) |
| D11 | API conventions (versioning, pagination, DTO and unknown-key rules) are undecided. | no code | Medium | Deferred (plan section 8) |
| D12 | No concurrency limit around Argon2 work, in-memory rate-limit store only, no statement timeout. | `password.ts`, `auth/rate-limits.ts`, `db.ts` | Medium | Statement and pool timeouts: Deferred (plan section 8). Bulkhead: Open. Rate-limit store: Accepted (`SPEC.md` section 9 "counters live in process memory") |

### 4.3 Error handling and logging (E)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| E1 | The 500 handler logs only the error class. For Prisma every failure shows the same class name. | `error-handler.ts` L25, test in `app.test.ts` | Medium | Open |
| E2 | No security audit trail. 401, 403 and 429 responses are not logged. | `error-handler.ts` | Medium | Pending (plan open question O1b covers security-event logging; O1a covers general request logging) |
| E3 | Database connection and pool failures return a generic 500. | `error-handler.ts` | Medium | Open |
| E4 | `Retry-After` is replaced with the full window. | `auth/rate-limits.ts` `rateLimited()` | Medium | Tracked (F5) |
| E5 | A malformed stored hash becomes a silent 401 with no log. | `auth/routes.ts` L127-136 | Low | Open |
| E6 | Any unique violation is reported as "email already registered". | `auth/routes.ts` L30-40, L88 | Medium | Tracked (F9) |
| E7 | No `unhandledRejection` or `uncaughtException` handlers. | `index.ts` | Medium | Deferred (plan section 8 "process signal handling") |
| E8 | No global Angular `ErrorHandler`, no bootstrap failure fallback. | `main.ts`, `app.config.ts` | Medium | Open |
| E9 | Error envelope is custom, not RFC 9457. | `api-error.ts` | Low | Accepted (plan section 7) |

### 4.4 Express and platform (X, M)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| X1 | No request or access logging. | `app.ts`, `index.ts` | Medium | Pending (plan O1, DV3) |
| X2 | No response compression. No baseline limiter on all `/api` routes. | `app.ts` | Medium | Open |
| X3 | Node HTTP keep-alive and header timeouts are defaults. | `index.ts` | Low | Open |
| X4 | No init process in the container (Node is PID 1). | `Dockerfile` | Low | Open |
| X5 | Health stays green during shutdown. | `index.ts`, `app.ts` | Low | Open |
| X6 | `req.ip ?? ""` in the pair key can merge clients. | `auth/rate-limits.ts` L52 | Low | Tracked (F8) |
| X7 | `cookieParser()` is mounted for all routes including static files. | `app.ts` L113 | Low | Open |
| X8 | `app.disable("x-powered-by")` duplicates helmet. | `app.ts` | Low | Open |
| X9 | No `Permissions-Policy`, no CSP reporting endpoint. | `app.ts` | Low | Open |
| M4 | Server lint uses non-type-checked presets. Type-aware rules (`no-floating-promises`, `no-misused-promises`) are off. Client has no `angular-eslint`. | `server/eslint.config.js`, `client/eslint.config.js` | Medium | Tracked in part (F18 for Angular templates). Server rules: Open |
| M5 | Email uniqueness is case-sensitive in the database. Lowercasing lives only in Zod. | `schema.prisma` `User.email`, `auth/schemas.ts` | Medium | Pending (plan O4 asks about canonicalization, not the constraint) |
| M7 | Observability: console logs only, health is the platform check and depends on the database. | `index.ts`, `app.ts`, `render.yaml` | Medium | Partly Deferred (plan section 8 "access logging"). Pino: Declined (plan section 7) |
| M8 | Static caching: `immutable` for all files except `index.html`. No compression. | `app.ts` L62-71 | Low | Tracked for caching (F17). Compression: Open |
| M9 | GitHub Actions pinned by tag, no SAST, no coverage report, client built three times. | `.github/workflows/ci.yml` | Low | CodeQL and SBOM: Declined (plan section 7). Tag pinning: Open |
| M10 | No `README.md`. No formatter configuration. | repo root, mixed wrap widths between `seed-transaction.ts` and `routes.ts` | Low | README: Deferred (`SPEC.md` section 5 Milestone 4). Formatter: Open |
| M1 | `dummyHash` is optional, so login can fail at request time. | `auth/routes.ts` L117-121, `app.ts` | Medium | Tracked (F6) |
| M2 | Unchecked casts for `res.locals` values. | `auth/routes.ts`, `auth/require-auth.ts` | Medium | Tracked (F14) |
| M3 | Layering of `auth` (same as D1). | | Medium | Tracked (Step 4) |
| M6 | Startup `/api/auth/me` has no timeout and blocks bootstrap. | `app.config.ts` | Medium | Tracked (F4) |

### 4.5 Angular client (A, F)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| A1 | Forms are hand-rolled with signals. No client-side validation is performed today. | `login.page.ts`, `register.page.ts` | Medium | `@angular/forms`: Accepted (R-D6, D14). Client checks: Tracked (F11, Step 1) |
| A2 | No per-route page title, no focus management. | `app.routes.ts` | Medium | Tracked (F18) |
| A3 | `provideHttpClient` without `withFetch()`. | `app.config.ts` | Low | Open |
| A4 | HTTP responses are trusted without runtime validation. | `auth.service.ts` | Low | Open |
| A5 | No bundle budgets. All routes imported eagerly. | `angular.json`, `app.routes.ts` | Low | Open |
| A6 | Field errors are not linked with `aria-describedby` or `aria-invalid`. Weak focus style. | templates | Medium | Tracked (F18) |
| A7 | `user` signal is tri-state (`undefined`, `null`, user). | `auth.service.ts` | Low | Open |
| A8 | No `angular-eslint`. No end-to-end test. | `client/eslint.config.js` | Medium | Template lint: Tracked (F18b, needs owner approval for the devDependency). Automated Playwright: Declined (plan section 7). The manual browser walkthrough I2 is still required (plan step 6) |
| A9 | `index.html` has no description, favicon or `noscript` message. | `index.html` | Low | Open |
| A10 | Page fields are `public` where only the template reads them. | `*.page.ts` | Low | Open |
| F1 | Login validation errors are never rendered. | `login.page.ts` renders only `errors().form` | Medium | Tracked (F1) |
| F2 | Failed logout is shown as success. | `auth.service.ts`, `dashboard.page.ts` | Medium | Tracked (F2, DV2) |
| F3 | `initFailed` is never reset. | `auth.service.ts` | Low | Tracked (F3) |

### 4.6 Database (P)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| P1 | Foreign-key indexes missing (same as H3). | `schema.prisma` | High | Declined for now (plan section 7) |
| P2 | Connection pool has no `max`, idle timeout, statement timeout or `idle_in_transaction_session_timeout`, and no explicit TLS setting. | `db.ts` | Medium | Deferred (plan section 8 "DB pool and statement timeouts") |
| P3 | One owner-level database role for the app, migrations and seed. | `docker-compose.yml`, `render.yaml` | Medium | Open |
| P4 | JSONB columns have no CHECK constraints. | init migration | Medium | Open (schema change needs a migration plan, plan section 7) |
| P5 | `TIMESTAMP(3)` without time zone. No length limits on text columns. | `schema.prisma` | Low | Open (same note as P4) |
| P6 | `FieldTypeName` is a hand-written copy of the Prisma `FieldType` enum. knip also reports it as an unused exported type (EV-09). | `seed/fixtures.ts` L8-17 | Low | Open |
| P7 | No zero-downtime migration convention. | `prisma/migrations` | Medium | Deferred (D16 covers migration delivery only; a broader migration and rollback convention is not decided) |
| P8 | `@updatedAt` and UUIDv7 defaults are client-side, so raw SQL writes bypass them. | `schema.prisma`, `seed/seed-transaction.ts` | Low | Open |
| P9 | Login deletes then creates a session in separate statements. | `auth/routes.ts` L142-151 | Medium | Tracked (F7) |
| P10 | No Prisma `log` configuration. | `db.ts` | Low | Open |
| P11 | No retention, deletion or export policy for submission data. | S: `SPEC.md` | Medium | Deferred (plan section 8 "data retention") |
| P12 | Free Render Postgres plan: backups and expiry unverified. | `render.yaml` | Medium | Deferred (plan section 8 "backups") |

### 4.7 Testing (T)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| T1 | No end-to-end browser test. | no files | Medium | Declined for automated E2E (plan section 7). The manual browser walkthrough I2 is still required (plan step 6) |
| T2 | Tests stub Prisma with `as unknown as PrismaClient`. | `app.test.ts`, `static.test.ts` | Low | Open |
| T3 | No coverage reporting or thresholds. | `vitest.config.ts`, `ci.yml` | Medium | Open |
| T4 | Production cookie attributes not asserted in the two read test files. | `auth.test.ts`, `app.test.ts` | Medium | Tracked (plan T5) |
| T5 | Wall-clock assertions and fixed sleeps. | `app.test.ts` (`< 2000`, `setTimeout 50`) | Low | Open |
| T6 | No property tests for password normalization or policy. | not seen | Low | Open |

### 4.8 REST API (R)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| R1 | Field issue codes are Zod internals uppercased. | `auth/schemas.ts` L24 | Medium | Tracked (F10) |
| R2 | Wrong method on a known path returns 404, not 405. | `app.ts` | Low | Declined (plan section 7) |
| R3 | `201` on register has no `Location`. | `auth/routes.ts` | Low | Open |
| R4 | No API version prefix, no OpenAPI. | | Medium | Versioning: Deferred (plan section 8). OpenAPI: Open |
| R5 | `400` is used for all validation failures. | S: `SPEC.md` | Low | Accepted (plan section 7) |
| R6 | `PUT /api/forms/:id` is last-write-wins across tabs. | S: `SPEC.md` section 4 | High | Deferred (plan section 8 "optimistic concurrency") |
| R7 | CSV export has no formula-injection neutralization. | S: `SPEC.md` section 5 | High | Deferred (plan section 8) |
| R8 | List endpoints have no pagination scheme. | S: `SPEC.md` | Medium | Deferred (plan section 8) |
| R9 | CSV export is not specified as streaming. | S: `SPEC.md` | Medium | Deferred (plan section 8) |
| R10 | Public submission size, rate, duplicate and spam rules are underspecified. | S: `SPEC.md` | High | Deferred (plan section 8) |
| R11 | `RATING` and `NUMBER` have no stored range or constraint. | `schema.prisma`, S: `SPEC.md` | Medium | Pending (owner decision, plan section 8) |
| R12 | Public form fetch will be `no-store` through the global `/api` middleware. | `app.ts` L114 | Low | Open |
| R13 | Publish and unpublish are fields of `PUT`. | S: `SPEC.md` | Low | Accepted (`SPEC.md` locks the current shape) |
| R14 | Public DTOs and unknown-key rejection are not defined. | | Medium | Deferred (plan section 8 "DTO and unknown-key rules") |
| R15 | UUIDv7 ids expose creation time. | `schema.prisma` | Low | Accepted (SPEC locks UUIDv7) |

### 4.9 Domain (DM)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| DM1 | No domain layer. `buildFieldsSnapshot` lives in seed fixtures but production submissions will need it. | `seed/fixtures.ts` L54-68 | Medium | Open |
| DM2 | Demo and canonical concepts sit in the core schema and production code (`reserved`, `seedKey`, `CANONICAL_FORM_PROTECTED`, demo email in `routes.ts`). | `schema.prisma`, `api-error.ts`, `auth/routes.ts` L19 | Medium | Open |
| DM3 | All ids are plain `string`. | | Low | Declined (branded IDs, plan section 7) |
| DM4 | No explicit state machine for form status. | | Low | Open |
| DM5 | Per-submission snapshot versus versioned definitions. | S: `SPEC.md` section 4 | Low | Declined (plan section 7: `FormVersion`) |
| DM6 | No domain event seam. | | Low | Declined (plan section 7: event bus) |
| DM7 | A future unique `(formId, order)` would conflict with reorder writes. | `schema.prisma` | Low | Open |
| DM8 | Bounded contexts are not named. | | Low | Open |

### 4.10 Environment and configuration (V)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| V1 | `NODE_ENV` switches cookie name and `Secure`, CORS mounting, static serving and defaults. | `auth/cookies.ts`, `app.ts` L107, `index.ts` L14 | Medium | Open |
| V2 | `CLIENT_ORIGIN` comes from `RENDER_EXTERNAL_URL`. A custom domain would make the origin guard reject every POST. | `render.yaml` | Medium | Open |
| V3 | `.env` is loaded in production too, relative to the working directory. | `env.ts` L6-7, `prisma7.config.ts` L5 | Low | Open |
| V4 | Importing `env.ts` has a side effect (loads `.env`). | `env.ts` | Low | Open |
| V5 | `npm run seed` has no target guard. | `prisma/seed.ts` | Low | Open |
| V6 | `proxy.conf.json` hard-codes port 3000. | `client/proxy.conf.json` | Low | Open |
| V7 | `CLIENT_ORIGIN` accepts a path. `TRUST_PROXY_HOPS` is validated outside the schema. | `env.ts`, `app.ts` | Medium | Tracked (F13) |
| V8 | `.env.example` has almost no comments. | `.env.example` | Low | Open |
| V9 | No explicit `TZ`, no staging or preview environment. | `Dockerfile`, `render.yaml` | Low | Open |
| V10 | A production start with no `client/` folder serves 404 everywhere without a warning. | `index.ts`, `app.ts` `mountStatic` | Medium | Tracked (F12) |

### 4.11 Other low-severity items

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| L-01 | Register reveals whether an email is registered. | `auth/routes.ts` L88-90 | Low | Accepted (`SPEC.md` section 9) |
| L-02 | Register does not remove a session cookie the browser already holds. | `auth/routes.ts` L56-96 | Low | Open |
| L-03 | `ApiError` accepts any status and code pairing. | `api-error.ts` | Low | Open |
| L-04 | Zod objects are not strict, unknown keys are stripped silently. | `auth/schemas.ts` | Low | Deferred (plan section 8, unknown-key rules) |
| L-05 | Server `tsconfig` omits `noImplicitReturns`, `noPropertyAccessFromIndexSignature` and `noUnusedLocals`. The client sets the first two. | `server/tsconfig.json`, `client/tsconfig.json` | Low | Open |
| L-06 | The Prisma CLI is present in the runtime image by accident. | `Dockerfile` L40-46 | Low | Accepted (documented in `SPEC.md` section 2) |
| L-07 | `docker-compose` runs production mode over plain HTTP with a `Secure` `__Host-` cookie. | `docker-compose.yml`, `auth/cookies.ts` | Low | Tracked (R-D7, Step 5) |
| L-08 | CORS is configured for development but `proxy.conf.json` already makes requests same-origin. | `app.ts`, `client/proxy.conf.json` | Low | Open |
| L-09 | `ApiErrorCode` already contains `CANONICAL_FORM_PROTECTED` for an unbuilt feature. | `api-error.ts` | Low | Accepted (approved contract, plan section 7) |
| L-10 | Dev-only `isolate: false` hint from Vitest is not adopted. | EV-03 | Low | Not applicable: database tests need isolation |

### 4.12 Findings from the pasted tool output (N)

| ID | Finding | Evidence | Sev | Disposition |
| -- | ------- | -------- | --- | ----------- |
| N-01 | Server has 18 unused exports and 4 unused exported types: `HEALTH_TIMEOUT_MS`, `CSP_DIRECTIVES`, `sessionCookieName`, `PASSWORD_MIN_CODE_POINTS`, `PASSWORD_MAX_CODE_POINTS`, `DEMO_EMAIL` (`auth/routes.ts`), `isExpiredAt`, `CONNECTION_TIMEOUT_MS`, `CLIENT_HEADER`, `AUTH_BODY_LIMIT`, `mapParserError`, `REQUEST_ID_HEADER`, `DEFAULT_LOCK_TIMEOUT_MS`, `MAX_LOCK_TIMEOUT_MS`, `MAX_SEED_ATTEMPTS`, `SEED_TEST_APPLICATION_NAME` (truncated in output), `delay`, `TEST_DATABASE_NAME`, and types `RegisterInput`, `FieldTypeName`, `AnswerValue`, `SeedSubmissionFixture`. | EV-09 | Low | Open |
| N-02 | Client has 1 unused export (`CLIENT_HEADER`) and 1 unused type (`FieldIssue`). | EV-10 | Low | Open |
| N-03 | Server `DEMO_EMAIL` in `auth/routes.ts` is an unused export and duplicates the constant in `seed/fixtures.ts` and the client login page. | EV-09, `auth/routes.ts:19`, `seed/fixtures.ts:4`, `login.page.ts:7` | Low | Open |
| N-04 | knip reports `prisma7.config.ts` as an unused file. The Prisma CLI loads it, and `M1-verification.md` (the "Prisma config" row, checked later against the file) records that `prisma generate` loads `server/prisma7.config.ts`. Treat as a tool false positive. | EV-09 | Info | None needed |
| N-05 | madge reports 8 cycles, all inside `generated/prisma`. No first-party cycle appears. | EV-11 | Info | None needed |
| N-06 | Client eslint config triggers `MODULE_TYPELESS_PACKAGE_JSON` on every lint run. | EV-06 | Low | Open |
| N-07 | Login and register pages duplicate submit and state-handling blocks (two 9-line clones). | EV-14 | Low | Open (related to F18 template work, not tracked as duplication) |

## 5. Security coverage (ASVS 5.0 chapters)

| Chapter | Status | Basis | Findings |
| ------- | ------ | ----- | -------- |
| V1 Encoding and sanitization | Partial | No `innerHTML`, `bypassSecurityTrust` or `*Unsafe` raw SQL found by pattern search in `server/src`, `server/prisma`, `client/src` (R) | |
| V2 Validation and business logic | Partial | Zod on all auth routes (R). Business-flow abuse not analyzed. | R10, L-04 |
| V3 Web frontend security | Partial | CSP and helmet read (R). No browser check (EV-26). | X9 |
| V4 API and web service | Partial | Section 4.8 | R1 to R15 |
| V5 File handling | N/A | No uploads. CSV export is future work. | R7, R9 |
| V6 Authentication | Partial (password blocklist not read by the auditor; Pass only for what was read) | Argon2id parameters, NFC, dummy verify, generic 401, enumeration tests (R, O). Recovery and verification flows do not exist. | H2, L-01, S-01 |
| V7 Session management | Partial (S12 and the production-cookie test are not yet written; see remediation plan steps 2 and 3) | 256-bit token, SHA-256 at rest, idle and absolute expiry, `__Host-` cookie (R, O) | H2 |
| V8 Authorization | Partial | Design only. No owner-scoped resource routes exist. | D3 |
| V9 Self-contained tokens | N/A | Opaque sessions | |
| V10 OAuth and OIDC | N/A | | |
| V11 Cryptography | Partial | Token entropy and hashing read (R). No key management exists (none needed). | |
| V12 Secure communication | Not assessed | TLS terminates at Render. HSTS comes from helmet defaults. Not verified. | |
| V13 Configuration | Partial | Section 4.10 | V1 to V10 |
| V14 Data protection | Partial | `select` excludes `passwordHash` (R, tested in `auth.test.ts`). No retention or privacy policy. | P11 |
| V15 Secure coding and architecture | Partial | Section 4.2. No ReDoS scan, no prototype-pollution review. | D1 to D12 |
| V16 Security logging and error handling | Partial | Opaque 500s tested (R). No security event logging. | E1, E2, E5 |
| V17 WebRTC | N/A | | |

### 5.1 Security items beyond the chapters

| ID | Item | Status | Disposition |
| -- | ---- | ------ | ----------- |
| S-01 | No email verification, password reset or password change | Gap | Deferred (plan section 8) |
| S-02 | No session list or sign out everywhere | Gap | Open |
| S-03 | Public form builder can host phishing or spam. No per-user form caps, creation limits or report path. | Gap | Open |
| S-04 | Demo account is a public credential in production. Allowed actions are defined in `SPEC.md` section 8. | Partial | Deferred (plan section 8 "demo account permissions") |
| S-05 | Supply chain: native install script for `argon2`, Actions pinned by tag, no image scan or SBOM | Partial | SBOM Declined (plan section 7). Others Open |
| S-06 | Threat model (STRIDE) | Gap | Open |
| S-07 | Argon2 memory budget on the target instance size (about 19 MiB per hash) | Not assessed | Open |
| S-08 | Secrets handling: `.env` ignored, `.env.example` placeholders only, gitleaks in CI (R) | Pass | |

## 6. API security (OWASP API Security Top 10:2023)

| Risk | Status | Basis |
| ---- | ------ | ----- |
| API1 Broken object level authorization | Partial | Design only (D3). No resource routes yet. |
| API2 Broken authentication | Partial (same open evidence as V6 and V7) | Section 5, V6 |
| API3 Broken object property level authorization | Partial | `select` used consistently (R). DTO and unknown-key rules not defined (R14). |
| API4 Unrestricted resource consumption | Partial | Rate limits, 100 kb auth body limit (R). H2, R9, R10, X2 open. |
| API5 Broken function level authorization | N/A | No roles |
| API6 Unrestricted access to sensitive business flows | Partial | Registration limited to 5 per hour per IP (R). Form creation and submission flows are not built. |
| API7 Server-side request forgery | N/A | No outbound requests today |
| API8 Security misconfiguration | Partial | helmet, CSP, generic errors (R). X9, V1, V2 open. |
| API9 Improper inventory management | Gap | No versioning or API description |
| API10 Unsafe consumption of APIs | N/A | No third-party API calls |

## 7. Lifecycle coverage (16-phase production readiness map)

| Phase | Status | Basis |
| ----- | ------ | ----- |
| 1 Governance | Partial | `AGENTS.md`, `PRINCIPLES.md`, branch rules, ADR rules read. Only one ADR exists. Risk register, license compliance of dependencies not assessed. |
| 2 Product | Partial | `SPEC.md` read. No SPEC-to-code traceability. `M1-verification.md` not read. |
| 3 UX | Partial | Templates read. No browser walkthrough (EV-26). |
| 4 Architecture | Partial | Section 4.2. No threat model or failure-mode analysis. |
| 5 Code | Partial | Manual review plus EV-09 to EV-14. No complexity or Sonar metrics (EV-31). |
| 6 Services and APIs | Partial | Section 4.8 |
| 7 Data | Partial | Schema, migration and seed read. No query plans, no backup or restore review. |
| 8 Security | Partial | Section 5 |
| 9 Privacy | Gap | No data inventory, retention or user-rights process (P11) |
| 10 Testing | Partial | EV-03, EV-07 observed. Coverage unknown (EV-23). Most test files not read (section 2.3). |
| 11 Platform and delivery | Partial | `Dockerfile`, `ci.yml`, `render.yaml`, `dependabot.yml` read. Ruleset JSON not read. |
| 12 Operations and SRE | Gap | No SLOs, alerts, metrics, tracing, runbooks or restore drill found (M7, P12) |
| 13 Documentation | Partial | `SPEC.md` and ADR read. Remaining `docs/ai` files not read. README Deferred. |
| 14 Trust and safety | Gap | S-03 |
| 15 AI governance (agent-written code) | Not assessed | Dependency provenance, license contamination, session-log hygiene not reviewed |
| 16 Specialized domains | Not assessed | Accessibility law and privacy law applicability depend on the user base, which the owner has not stated |

## 8. Twelve-factor map

| Factor | Status | Basis |
| ------ | ------ | ----- |
| Codebase | Pass | One repository, one deployable |
| Dependencies | Partial | Exact pins and EV-04, EV-08 (zero audit findings). The lockfiles themselves were not inspected by the auditor |
| Config | Partial | Environment variables used. V1 to V4. |
| Backing services | Pass | Database through `DATABASE_URL` |
| Build, release, run | Partial | Multi-stage build. Migration delivery open (H1). |
| Processes | Partial | Stateless except in-memory rate limiters (accepted, `SPEC.md` section 9) |
| Port binding | Pass | `PORT` read from the environment |
| Concurrency | Not assessed | Single instance |
| Disposability | Partial | Graceful shutdown with forced-exit timer (R). E7, X5. |
| Dev and prod parity | Partial | Compose runs production mode. L-07. |
| Logs | Partial | Written to stdout. Unstructured (M7). |
| Admin processes | Partial | Seed and `test:reset` exist. V5. |

## 9. Sources used as scope maps

- ISO/IEC 25010:2023 quality characteristics.
- OWASP ASVS 5.0 and OWASP Top 10:2025, as summarized in the Endor Labs secure code review checklist: https://www.endorlabs.com/learn/secure-code-review-checklist
- OWASP API Security Top 10:2023 (still the current edition): https://rafter.so/blog/owasp-api-security-top-10
- Production readiness checklist (16 phases, stable control IDs): https://github.com/marinjursic/production-readiness-checklist
- Full-stack production domains guide: https://guide.organizedai.vip/full-stack-production-reality/
- Supply chain posture (SLSA, SSDF, DORA): https://docs.cloud.google.com/software-supply-chain-security/docs/assess
- WCAG 2.2.
- The Twelve-Factor App.

## 10. Counts

| Group | Rows |
| ----- | ---- |
| Evidence rows observed | 14 (EV-01 to EV-14) |
| Evidence rows not observed | 12 (EV-20 to EV-31) |
| Findings (sections 4.1 to 4.12) | 125 |
| Findings whose disposition is only Open (optionally with a note) | 54 |

The other findings carry Tracked, Deferred, Accepted, Declined or Pending, and many rows combine two dispositions, so no per-disposition tally is given. The counts above are row counts of the tables in this file, not a score.
