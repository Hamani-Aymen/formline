# Milestones 2 and 3 plan: Form builder, public submission, dashboard and responses

Status: **draft 3, awaiting owner approval.** Draft 2 was draft 1 reviewed against the code and the Milestone 1 documents. Draft 3 adds the points raised by three external reviews that the checkout confirms, and lists the points where the reviews disagree as open owner choices. This document changes no code. Implementation starts only after the owner approves this plan, and then one slice at a time (section 5).

Branch: `feat/m2-m3-forms-and-responses`. The scope of this branch is the whole of Milestones 2 and 3: this plan and then the implementation, slice by slice. Implementation never happens on `develop` or `main` (`.cursor/rules/branch-workflow.mdc`).

Authority: [SPEC.md](../../SPEC.md) sections 4, 5 (Milestones 2 and 3), 8 and 9. This plan restates no SPEC rule as new. Where SPEC is silent, the plan lists the gap in section 4 as an owner decision and gives a recommendation. A recommendation is not a decision.

## 1. Classification and scope

**Classification: non-trivial.** It adds many endpoints, a public unauthenticated surface, a CSV export, a Zod contract per route and a large client area.

**In scope**

- Milestone 2: Forms CRUD API (`GET/POST /api/forms`, `GET/PUT/DELETE /api/forms/:id`, `POST /api/forms/:id/duplicate`) and the Builder (`/forms/:id/edit`).
- Milestone 3: public API (`GET /api/public/forms/:slug`, `POST /api/public/forms/:slug/submissions`), responses API (`GET /api/forms/:id/submissions`, `GET /api/forms/:id/submissions/export.csv`), the Public Form Page (`/f/:slug`), the real Dashboard (`/dashboard`) and the Responses Page (`/forms/:id/responses`).
- API tests named in SPEC for each milestone, plus client unit tests for new pure logic.
- CI additions only where a new test file needs them (the existing server and client test steps already run `npm test`).

**Out of scope**

- Any schema or migration change. SPEC section 4 says the full schema exists since Milestone 1. If an implementation step finds the schema insufficient, stop and ask.
- Milestone 4 work: toasts, skeletons, 404 page polish, seed on deploy.
- Any change to `SPEC.md`, the ADRs, or the Module 1 to 3 plans.
- Account features (password change, delete, and so on).

## 2. Verified baseline (read from the checkout)

| Fact | Source |
| --- | --- |
| `createApp` mounts `requestId`, `helmet` with the locked CSP, CORS outside production, `cookieParser`, `noStore` on `/api`, the health route, the Origin and `X-Formline-Request` guards for every `/api` path, the auth router, a JSON 404 for unknown `/api` paths, optional static serving with an SPA fallback, `errorHandler` | `server/src/app.ts:102-173` |
| The Origin and client-header guards cover every `POST`, `PUT`, `PATCH` and `DELETE` under `/api`, so new routes inherit them. This includes the public submission `POST`: a request without the exact `CLIENT_ORIGIN` as `Origin` gets `403`. Tests for public submissions must send `Origin` and `X-Formline-Request: 1`. Embedding a form on another site is not supported (consistent with `frame-ancestors 'none'` and `docs/ai/M1-module-3-plan.md` line 512) | `server/src/app.ts:142`, `server/src/guards.ts:3-30` |
| Errors use one envelope `{ error: { code, message, details? } }` through `ApiError`. Messages are fixed per code and never built from input. `CANONICAL_FORM_PROTECTED`, `NOT_FOUND`, `VALIDATION_FAILED`, `PAYLOAD_TOO_LARGE`, `BAD_REQUEST` and `RATE_LIMITED` already exist. Field issues are `{ path, code }` with the codes `FIELD_INVALID`, `FIELD_TOO_SHORT`, `FIELD_TOO_LONG` | `server/src/api-error.ts:5-82`, `server/src/auth/schemas.ts:22-47` |
| `requireAuth(env, store, now)` returns `401 UNAUTHENTICATED` and stores the user for the handler; `getAuth(res)` reads it. `createApp` already holds `store` and `now`, so a forms router can be built from them | `server/src/auth/require-auth.ts`, `server/src/auth/request-context.ts`, `server/src/app.ts:105-107` |
| The only JSON body parser is `authJsonParser()` with a fixed 100kb limit and a mapper for parser errors | `server/src/json-body.ts:4-45` |
| `parseBody` (Zod to `ApiError.validation`) lives in `src/auth/schemas.ts`. A new module must not import from `auth/`, so it moves to a shared file without a behaviour change | `server/src/auth/schemas.ts:41-47` |
| Auth code is layered routes, service, repositories. The service returns result unions (`kind: "created" \| ...`) and never imports `express`, `ApiError` or Prisma. The route turns results into `ApiError` with an exhaustive `switch` and an `assertNever`. ESLint `no-restricted-imports` enforces this per file for `src/auth/**` only, so new folders need their own blocks | `server/eslint.config.js:33-71`, `server/src/auth/routes.ts`, `server/src/auth/auth.service.ts` |
| `FormField.options` is `Json?`, `order` is `Int`, `seedKey` is `String?`. `Form.updatedAt` is `@updatedAt`. `FormSlug.form` is a Prisma back-relation only (no column). Relations: `Form.formSlug` (`onDelete: Restrict`), `Form.fields`, `Form.submissions`, `FormField.form` and `Submission.form` cascade | `server/prisma/schema.prisma:49-97` |
| The only indexes are the unique ones. `FormField(formId, seedKey)` and `Submission(formId, seedKey)` serve lookups by `formId` through the composite prefix. There is no index on `Form(userId)` and none that covers ordering by `submittedAt`. Fine at MVP size; an index needs a migration and is out of scope unless the owner asks | `server/prisma/migrations/20261219120000_init/migration.sql:85-100` |
| A field without options is stored as SQL `NULL` (`Prisma.DbNull`), while `fieldsSnapshot` carries JSON `null` and `placeholder: null`. Decision recorded in Module 2, and Milestone 2 field routes must store it the same way. The snapshot shape is `{ id, type, label, placeholder, required, options, order }` | `docs/ai/M1-module-2-plan.md` line 385, `server/src/seed/seed-transaction.ts:50-61`, `server/src/seed/fixtures.ts:49-67` |
| Seed answers store only answered fields. A skipped field has no key (it is not `null`). Checkbox answers are `string[]`, rating and number answers are JSON numbers | `server/src/seed/fixtures.ts:19, 96-114` (`AnswerValue`, `buildSubmission`) and the fixtures that follow |
| The only existing unique-violation check, `isUniqueViolation` in `src/auth/user.repository.ts`, accepts any `P2002` or `23505` from any constraint. It is not safe for the slug retry (see section 3) | `server/src/auth/user.repository.ts:30-40` |
| Raw SQL locks already exist in the seed (`$queryRaw` with `FOR UPDATE`, uuid cast `${id}::uuid`). An invalid uuid string in such a statement is a database error, so every `:id` is validated before it reaches SQL | `server/src/seed/seed-transaction.ts:102-103, 176-177` |
| Nothing handles a `URIError` from a malformed percent-encoded path parameter today. `docs/ai/M1-module-3-plan.md` line 212 says the Milestone 2 plan must add a trusted marker when the first parameter route (`/api/forms/:id`) lands | `docs/ai/M1-module-3-plan.md` line 212; no `URIError` in `server/src` |
| Static serving falls back to `index.html` for extensionless `GET` and `HEAD` paths that accept HTML, and only after the `/api` 404, so `/f/:slug` and `/forms/...` need no server change and an unknown `/api` path never returns HTML | `server/src/app.ts:78-100, 157-165` |
| Client routes are `login`, `register`, `dashboard`, `""` (redirect to `dashboard`) and `**` (redirect to `dashboard`). New routes must be added before `**`. `authGuard` waits for `AuthService.initialize()` and redirects to `/login` without a return URL. `guestGuard` redirects signed-in users to `/dashboard` | `client/src/app/app.routes.ts`, `client/src/app/auth/auth.guards.ts` |
| The interceptor applies to `/api/` URLs only: it adds `withCredentials`, adds `X-Formline-Request: 1` on mutating methods, and on a `401` signs the user out and goes to `/login` only when `clearUser` finds a signed-in user for that generation. Public endpoints never return `401` and an anonymous visitor has no user to clear, so the public page needs no interceptor change. Cost to know: the app initializer calls `GET /api/auth/me` for every visitor, so every anonymous respondent produces one expected `401` | `client/src/app/auth/auth.interceptor.ts`, `client/src/app/auth/auth.service.ts`, `client/src/app/app.config.ts` |
| `readApiFailure` already maps an `HttpErrorResponse` to `{ code, fields }` | `client/src/app/auth/api-types.ts:19-50` |
| The dashboard shell is `client/src/app/pages/dashboard.page.ts`. `pages.spec.ts` tests its logout flow (`DashboardPage logout`), so replacing the shell must keep Logout and that spec | `client/src/app/pages/pages.spec.ts:487-` |
| The dev server proxies `/api` to `http://localhost:3000` (`proxyConfig` in `angular.json`) | `client/proxy.conf.json`, `client/angular.json:40` |
| Server tests: one file at a time (`fileParallelism: false`); API tests build the real app over a real `PrismaClient` on `formline_test` (`createApp(prisma, readTestEnv(), { dummyHash })`); users are created with a unique email domain and deleted in `afterEach` (forms cascade); `FormSlug` rows can never be deleted, so every create or duplicate test leaves one permanent row (use unique titles; `npm run test:reset` clears them) | `server/vitest.config.ts`, `server/src/auth/auth.test.ts:11-75`, `server/src/form-slug.test.ts:19-27, 40-70`, `server/src/testing/test-database.ts` |
| Seed suites delete the demo user in `beforeEach`, which cascades to the canonical forms. A forms test that needs a canonical form must call `runSeed(prisma)` itself. The seed harness reserves the slugs `seed-test-extra-1` to `-4`; forms tests must not use those titles or slugs | `server/src/seed/seed.test.ts:135-137`, `server/src/seed/run-seed.ts:55`, `server/src/testing/seed-harness.ts:259-288` |
| CI: migrations, typecheck, lint, a fresh-database seed test, `npm test` (server and client), builds, Docker build, audit, gitleaks. No workflow change is needed for new test files | `.github/workflows/ci.yml` |
| Per-IP limits behind Render's proxy are **not verified**: live check L12 was NOT RUN and `M1-verification.md` says not to rely on per-IP limits in production | `docs/ai/M1-verification.md:162` |
| `origin/main` is `351b475` (the commit the live app runs, per the owner). The local `main` branch is stale at `6285efc` and was not pulled. `M1-verification.md:144` still records the earlier deployed commit `32bba86`; that line predates the repoint and is outdated (a doc fix for the owner to decide, outside this plan). The feature branch tip equals the fetched `develop` tip (`7b49fa4`). Draft 2 wrongly said `351b475` matched no ref: it read `packed-refs` and `refs/heads/main` but not the loose `refs/remotes/origin/main` | `.git/refs/remotes/origin/main`, `.git/FETCH_HEAD`, `.git/refs/heads/main`, `docs/ai/M1-verification.md:144` |

### Obligations inherited from Milestone 1 documents (draft 1 missed these)

| Obligation | Where it lands |
| --- | --- |
| Reserved-slug rejection and suffix retry only on a `FormSlug.slug` unique conflict. `23514` (reserved-slug CHECK) is not a concurrency retry. The adapter gives `constraint.index` for `23505`; `23514` has no constraint name. Check what Prisma surfaces (`P2002`) before assuming a raw code (`M1-verification.md` "Carry-forward") | Slice A: slug retry |
| Trusted marker for `URIError` on path parameters (`M1-module-3-plan.md` line 212) | Slice A |
| `options` SQL `NULL` versus snapshot JSON `null` (`M1-module-2-plan.md` line 385) | Slices A and C |
| Locking contract: any writer of `FormField` or `Submission` rows of a form locks the parent `Form` row first (`M1-module-2-plan.md`) | Slices A and C |
| Remediation plan section 9, "Before Milestone 2": owner-scoped repository methods (no unscoped `findById` for user-owned data, tests for missing and foreign resources), a transaction convention for multi-write use cases, a field-type registry, optimistic concurrency for form edits, API versioning and pagination, DTO and unknown-key rules | Section 3 and P12 |
| Remediation plan section 9, "Before public submissions": idempotency, size and rate controls, embedding policy, CSV formula neutralization, streaming export, rating and number rules | P1, P2, P4, P6, P15 and the notes in slice C |

## 3. Architecture (for owner review)

Same pattern as `src/auth`: HTTP, application rules and persistence stay separate, with the simplest structure that keeps those boundaries. No generic base classes.

```
server/src/
  validation.ts           parseBody and the Zod issue mapping, moved out of auth/schemas.ts (no behaviour change)
  field-types.ts          the nine field types in one registry: which accept options, a placeholder, an answer
  forms/
    routes.ts            HTTP only: parse, call service, map result to response
    schemas.ts           Zod request schemas and DTO shaping (strict objects: unknown keys rejected)
    forms.service.ts     application rules: canonical protection, field-id rules, publish checks
    forms.repository.ts  Prisma access, owner-scoped queries, the transactions with row locks
    slug.ts              pure slug derivation (SPEC section 4) + suffix generation (suffix source injectable)
  public-forms/
    routes.ts, schemas.ts, public-forms.service.ts, public-forms.repository.ts
    answer-validation.ts pure: validate answers against one field definition
  responses/
    routes.ts, responses.service.ts, responses.repository.ts
    columns.ts           pure: column identity and ordering (SPEC section 4)
    csv.ts               pure: RFC-4180 writer and the P6 rules
```

Dependency direction: `routes` imports `service` and `schemas`; `service` imports a repository **interface**; the Prisma implementation sits in `repository` and is the only file that imports the generated client. `slug.ts`, `answer-validation.ts`, `columns.ts`, `csv.ts` and `field-types.ts` import nothing from Express or Prisma, so they are unit-testable without a database.

Rules taken from the existing auth code and the remediation plan:

- **Services return result unions, routes build `ApiError`.** A service never imports `express` or `api-error.js`. Routes use an exhaustive `switch` with a `never` check (same as `auth/routes.ts`).
- **Owner-scoped repository methods only.** Every repository method for a form, field or submission takes the owner's `userId`. There is no unscoped `findById`. A missing form and another user's form produce the same result value, so the route cannot tell them apart.
- **Transaction convention.** Ownership, the row lock and the canonical check must run in one transaction (SPEC section 4), but the service may not import Prisma. The repository therefore exposes a unit-of-work method such as `withOwnedForm(userId, formId, mode, work)`: it opens the transaction, runs `SELECT … FROM "Form" WHERE id = $1 AND "userId" = $2 FOR UPDATE` (or `FOR SHARE`), returns "not found" when no row matches, and otherwise hands a narrow interface of locked-form operations to the service's callback. One statement establishes ownership and takes the lock, so a non-owner never waits behind another user's lock and the canonical check runs only after both. The service holds the rules; the repository holds the SQL.
- **Path parameters.** One shared `:id` parser validates a UUID with Zod before any SQL. A malformed id is handled as P11 decides. A `URIError` from percent-decoding is converted to `ApiError` at the point of decoding (a router-level `param` handler or wrapper), not by trusting a `status` property (`M1-module-3-plan.md` line 212).
- **Slug retry.** Only a unique violation on `FormSlug_slug_key` retries: the error is classified by the constraint the pinned Prisma and adapter expose (`P2002` meta, or `constraint.index` on the cause), confirmed by a lookup that the slug now exists, never by the generic `isUniqueViolation` from the auth repository. Any other error, including `23514`, is not retried. The suffix generator is injected so a test can force a collision. **Reserved slugs are avoided before the insert, not by catching `23514`:** a requested slug equal to one of the two canonical slugs (for example a form titled "Beta Waitlist") is treated as taken and goes straight to the suffix. This matters on a database where the seed has not yet inserted the reserved rows, where a plain insert would hit the reserved-slug `CHECK` (`23514`, not retried) instead of a unique conflict. The `CHECK` stays as the safety net.
- **ESLint.** `no-restricted-imports` blocks (a) `forms/routes.ts`, `public-forms/routes.ts` and `responses/routes.ts` importing a repository or Prisma, (b) every `*.service.ts`, `answer-validation.ts`, `columns.ts`, `csv.ts`, `slug.ts` and `field-types.ts` importing `express`, `api-error.js` or Prisma. Flat config replaces rule options per file, so each block is complete.
- **Body parsers.** `authJsonParser()` is generalised into `jsonParser(limit)` in `json-body.ts`; `authJsonParser()` stays as the 100kb wrapper with unchanged behaviour and tests.
- **Field types.** One registry lists the nine types and what each allows. Zod schemas, answer validation, columns and the client mirror are driven by it, so adding a type is one change plus an exhaustive `switch` failure everywhere it matters. The client keeps its own copy (separate package) with the same list.
- **DTO rules.** All request objects are strict (unknown keys are a `400`). There is no API versioning (SPEC defines none).

Client: `app/forms/` (API service, DTO types), `app/builder/` (builder page and block components), `app/public-form/`, `app/dashboard/` (replaces `app/pages/dashboard.page.ts`; `pages.spec.ts` and `app.routes.ts` are updated in the same slice), `app/responses/`. Standalone components and signals, Tailwind classes, same style as the existing pages. Client files reuse `readApiFailure`.

## 4. Decisions SPEC leaves open

P1 to P10 are draft 1's recommendations, annotated by the reviews. P11 to P18 are new. **None is approved.** Any row the owner changes becomes the decision of record in the approval note. Rows marked **OWNER PICK** are ones where the three external reviews disagree or where the checkout limits the options; the plan states the options and the evidence, and does not choose for the owner.

| ID | Question | Recommendation |
| --- | --- | --- |
| P1 | Public API rate limit (SPEC says "rate-limited", no numbers) | 60 requests per minute per IP for `GET`, 10 submissions per minute per IP, in-process memory like the auth limiters. Review note: L12 is NOT RUN, so behind Render's proxy the limiter might see one shared address. Then every visitor would share one bucket and the whole site would get 10 submissions a minute. Run L12 on the live site before slice C is deployed. |
| P2 | JSON body limits. **OWNER PICK.** | Draft 1's 256kb and 64kb contradict P3 and P4. Worst valid public submission: 50 `LONG_TEXT` answers of 5,000 characters is 250,000 characters (up to about 1 MB in UTF-8); 50 checkbox fields with 50 options of 200 characters each is about 500,000 characters. Worst valid form: 50 fields, each with 50 options of 200 characters, is about 500,000 characters (up to about 2 MB in UTF-8), above 256kb. Limits are measured in bytes. Options: **(A)** forms 1 MiB, public 256 KiB, document that extreme but valid input can still get `413`, and show a clear message in the UI (smaller unauthenticated attack surface). **(B)** forms 4 MiB and public 2 MiB, so every valid input fits (larger body accepted from anyone on the public route). **(C)** keep 256kb and 64kb and lower the P3 and P4 caps until the worst case fits. Reuse the error mapping in `json-body.ts`. Recommendation: A. |
| P3 | Caps on a form | Up to 50 fields, 50 options per choice field, title up to 200 characters, description up to 2000, label up to 300, placeholder up to 200, option text up to 200, thank-you message up to 2000. Reject beyond with `400 VALIDATION_FAILED`. |
| P4 | Answer rules per field type | `SHORT_TEXT` up to 500 characters, `LONG_TEXT` up to 5000, `EMAIL` valid email up to 254, `NUMBER` finite JSON number, `MULTIPLE_CHOICE` and `DROPDOWN` one of the options, `CHECKBOXES` array of unique options (empty counts as missing when required), `RATING` integer 1 to 5, `HEADING` takes no answer and any supplied answer is rejected. Unknown answer keys are rejected. An unanswered optional field has no key in `answers` (this matches the seed): an empty or whitespace-only optional text, email or number answer, and an empty checkbox array, count as unanswered and are not stored. An explicit `null` is rejected. Field issues carry the field id as `path` and never echo the submitted value. |
| P5 | `GET /api/forms/:id/submissions` pagination | `?page` (default 1) and `?pageSize` (default 25, max 100), newest first by `submittedAt` then `id`; non-integer or unsafe values are `400`; the response includes `total` and `lastSubmittedAt` (the Responses page needs both for its summary stats, independent of the page shown). |
| P6 | CSV formula injection | Prefix text values (text answers, choice answers, and the header labels, which are owner-controlled snapshot labels) that begin with `=`, `+`, `-`, `@`, tab, carriage return or line feed with a single quote. `NUMBER` and `RATING` values are written as plain numbers and are not prefixed, so `-5` stays a number. UTF-8 with a BOM so Excel opens it correctly. `Content-Disposition: attachment` with a file name stripped of control characters, quotes and path separators. |
| P7 | Publish checks. **OWNER PICK on the last sentence.** | Rejected with `400 VALIDATION_FAILED`: no fields, a field with an empty or whitespace-only label, a choice field with no options, an empty or whitespace-only option, or duplicate options in one field. Drafts may be incomplete. Draft 1 said "reject publish", which is ambiguous for a form that is already published. Recommendation: the checks apply to **every `PUT` whose resulting status is `PUBLISHED`**, not only the publish action, so a live form can never be saved broken. Consequence: autosave of a published form fails while it is incomplete, so the builder holds the save and shows what is incomplete. Alternative: check only at the moment of publishing, and a live form may be saved in a broken state. |
| P8 | Blank form created by `POST /api/forms` | Title `Untitled form`, status `DRAFT`, empty fields, default thank-you message `Thanks for your response.` |
| P9 | Does an unpublished form keep its public URL? | Yes. The slug is fixed (SPEC); the public lookup returns `404` while the form is `DRAFT`. |
| P10 | Builder save model | Explicit autosave: debounced `PUT` of the whole form, with a Save status indicator (Saving, Saved, Error with retry). Only one save is in flight per tab; edits made meanwhile are coalesced into the next save. Reason: a new field is sent without an id, so a second save sent before the first returns would send that field without an id again, and the server would delete the first copy and create another (new ids split response columns). The `PUT` response returns the full saved form with every server-assigned field id; the client merges those ids into local state without overwriting newer typing, and slice B tests that merge. See P12 for what two open tabs do to each other. |
| P11 | A `:id` that is not a UUID (for example `/api/forms/abc`), and a malformed percent-encoded path parameter (for example `/api/forms/%E0%A4%A`, which makes Express raise a `URIError`) | `404 NOT_FOUND`, the same body as a missing form, for both. The `URIError` is converted at the point of decoding (see section 3). Without validation, Postgres rejects the uuid cast and the route would return `500`. The same applies to the public `:slug`. |
| P12 | Two tabs editing one form. **OWNER PICK.** Remediation plan section 9 lists "optimistic concurrency for form edits" as an open item. | **(A) Last write wins.** The row lock (SPEC) serializes writes but does not detect a stale one: a stale tab's autosave overwrites the other tab's work and can delete fields added there. **(B) Optimistic concurrency.** `PUT` carries the `updatedAt` it loaded; a mismatch returns `409` with a new fixed code `FORM_CONFLICT`. It needs no schema change, but it is a contract SPEC does not define, the builder needs a conflict state, and `updatedAt` is set by the application at millisecond precision, so under the row lock the new value would be forced to be strictly greater than the old one. Recommendation: A for the MVP, knowing the cost. |
| P13 | Title of a duplicated form | `Copy of <title>`, cut to 200 characters. |
| P14 | CSV and table content beyond the field columns | First column `Submitted at` (ISO 8601, UTC), then the field columns. No submission id column. `CHECKBOXES` answers joined with `, `. A missing answer is an empty cell. `HEADING` fields have no column. |
| P15 | Double submit (idempotency). **OWNER PICK.** Remediation plan section 9 lists idempotency as an owner decision before public submissions. | The existing schema cannot carry an idempotency key safely. `Submission` has only one candidate, `seedKey` (unique per form), and SPEC reserves it for the ten canonical seed submissions (SPEC lines 93, 199, 203); a visitor-chosen key equal to `pf-sub-1` would collide with, and be overwritten by, a reseed. Options: **(A)** none: the client disables the button while the request is in flight and a second deliberate submit is a second response. **(B)** a best-effort in-memory key map with an expiry (no schema change; lost on restart; correct only for one container, which is the deployment). **(C)** a new column and migration (out of scope here; needs its own plan and your approval). Recommendation: A. |
| P16 | Responses table columns | The list response includes `columns` for the whole form, computed with the same identity and ordering as the CSV (SPEC section 4), so the table and the CSV agree and the client does not re-implement the ordering. Alternative: columns from the rows of the current page only (columns could change between pages). |
| P17 | `HEADING` field in `PUT` | Reject `required: true` and a non-null, non-empty `placeholder` on a `HEADING` with `400 VALIDATION_FAILED`. Alternative: accept and silently ignore them. |
| P18 | Slug of a blank form. **OWNER PICK.** SPEC derives the requested slug from the title and fixes it at creation (SPEC section 4). With P8's title `Untitled form`, every new form requests `untitled-form`, so the first gets `untitled-form` and later ones get `untitled-form-xxxx`, whatever the user later names the form. | **(A)** Accept this. SPEC is unchanged and `POST /api/forms` stays a bodyless "create blank form". **(B)** `POST /api/forms` also accepts an optional `title` (the Dashboard `+ New Form` and the builder could ask for a title first). SPEC says "create blank form", so this extends its contract. Recommendation: A. |

## 5. Slices (one at a time, each reviewed on its own)

Each slice lands its API, UI where it has UI, tests and a verification-doc update together (SPEC section 5). The owner authorizes each slice before code.

### Slice A: Forms API (Milestone 2, server)

- Shared groundwork, no behaviour change: `validation.ts` (move `parseBody`), `jsonParser(limit)`, the `:id` parser with the `URIError` marker, `field-types.ts`, ESLint blocks for `forms/`.
- `slug.ts` with unit tests for every SPEC derivation example (`café`, `Łódź`, `Straße`, empty to `form`, 64-character cap, suffix shortening, trailing-hyphen trim).
- Create and duplicate: one transaction that inserts `FormSlug` (`reserved = false`) then `Form` (and fields on duplicate), with the bounded whole-transaction retry on a `FormSlug_slug_key` unique conflict (8 tries, 4-character CSPRNG suffix). Never retry unrelated errors. Fields get new `uuid(7)` ids. `order` is the array index (the seed does the same). A field without options is stored with `Prisma.DbNull`.
- `PUT`: `withOwnedForm(..., FOR UPDATE)` first, then read fields in the same transaction; match fields by id; reject foreign, unknown and duplicate ids and any client-supplied id for a new field; delete omitted fields; reject unpublish of a canonical form with `403 CANONICAL_FORM_PROTECTED` only after ownership is established and the lock is held. The form row is always updated so `updatedAt` moves. The response is the full saved form with every server-assigned field id. The publish checks (P7) run for every `PUT` whose resulting status is `PUBLISHED`.
- `DELETE`: ownership and lock in one statement, canonical check, delete; the `FormSlug` row stays.
- `GET` list: response counts, slug from `FormSlug`, `isCanonical` derived from `FormSlug.reserved`. `GET /:id` the same plus ordered fields.
- Tests (one file per route group plus a locking test): CRUD, ownership isolation (missing, other user's form and malformed id give identical `404`), canonical protection (`403` for the owner, `404` for a non-owner, never a leak; canonical forms come from `runSeed(prisma)` and a session for the demo user), duplicate rules, slug retry (forced by the injected suffix), reserved slug never used, concurrent `PUT` and duplicate create, a locking test with a side client in the style of `seed-locking.test.ts`.

### Slice B: Builder UI (Milestone 2, client)

- Route `/forms/:id/edit` behind the auth guard. Inline title and description, `+ Add block` and `/` menu for all nine types, per-block label, placeholder, options editor, Required, reorder (up and down buttons first; drag-and-drop only if the owner asks), duplicate and delete block, thank-you editor, top bar (Save status, Preview, Publish or Unpublish, Copy public link when published). Canonical forms show no Unpublish or Delete.
- Pure logic with unit tests: form state reducer, block operations, slash-menu filtering, client-side mirror of the publish checks (P7), the one-save-in-flight queue and the merge of server-assigned field ids into local state without overwriting newer typing (P10). A `413` shows a clear message (P2).

### Slice C: Public and responses API (Milestone 3, server)

- `GET /api/public/forms/:slug`: join `FormSlug` to `Form` through `formSlugId`; `404` for missing, draft, or unlinked slugs.
- `POST …/submissions`: one transaction, a single statement that resolves the slug to its form and takes `FOR SHARE` on the form row (a form deleted in between yields `404`), re-check `PUBLISHED`, load fields once, validate with `answer-validation.ts`, store answers and `fieldsSnapshot` from that same in-memory definition (`options` as JSON `null` when absent).
- Responses list and CSV for the owner (`404` for missing, malformed and another user's form). The CSV is built in memory in this milestone; streaming is not planned (note for the owner: a form with very many responses makes the export large).
- `columns.ts` and `csv.ts` with unit tests for column identity `(fieldId, snapshot label)`, historical ordering, duplicate-label suffixes, quoting and the P6 and P14 rules.
- Public rate limiters added next to the auth ones (`RateLimitOptions` extended for tests).
- Tests: required, invalid email, draft rejection, wrong types, unknown keys, snapshot immutability after field edit and delete, CSV content, pagination, ownership, the interaction of `PUT` and submission locks, `403` for a public `POST` without `Origin`.

### Slice D: Public page, Dashboard, Responses page (Milestone 3, client)

- `/f/:slug` public page (no auth guard, before the `**` route), inline validation, submit loading state, Thank You screen, footer, and a state for a form that is missing or not published (copy to be confirmed with the owner when the slice is authorized).
- Dashboard replaces the shell and keeps Logout and its spec: cards or list with Draft or Published badge, response count, last updated, `+ New Form`, Edit, Responses, Copy Link, Duplicate and Delete (no Delete or Unpublish on canonical forms).
- `/forms/:id/responses`: summary stats, table from the list response (P16), empty state with Copy Link, Export CSV (a plain same-origin `GET`; the session cookie is sent by the browser).
- Unit tests for the pure client logic (answer validation mirror, table shaping).

## 6. Verification (owner runs; agents do not run terminals by default)

The verification record is `docs/ai/M2-M3-verification.md`, created in slice A and extended per slice. Results stay empty until the owner runs the checks.

Per slice, from the repository root, the owner runs the same set as Milestone 1 (typecheck, lint, build, tests). The exact commands are listed in the slice's hand-off and recorded in the verification doc. After slice D, one whole-milestone pass includes a Docker build, a manual end-to-end walk (sign in, create, edit, publish, submit publicly, view responses, export CSV, delete), live check L12 (owner's call; if it stays skipped, per-IP limits on the public routes are unverified in production and one shared bucket is possible) and a redeploy to Render by the owner (deploys are manual, `autoDeployTrigger: "off"`).

## 7. Approval requested

1. Approve this plan, or list changes.
2. Confirm or change P1 to P18, and pick on P2, P7, P12, P15 and P18. L12 stays your call: it blocks nothing in slice A; the risk is recorded in P1 and in section 6.
3. Authorize slice A.
