# Formline — Master Project Specification

## 1. Context and goal

Build a working MVP of **Formline**, a simplified, document-style SaaS form builder inspired by Tally ([tally.so](https://tally.so)).

- **Audience:** People who open the live URL, sign in, create and publish a form, fill it out as a respondent, and inspect the responses.
- **Minimum required:** User login, form creation, and hosted live online.
- **Explicitly out of scope:** Payments, subscriptions, pricing plans, billing, teams/orgs.
- **Working model:** AI coding agents write the implementation under strict engineering rules. The human engineer sets tasks, reviews every diff, owns database migrations, and makes all git commits manually.

Owner-approved decisions in this file are authoritative. They are listed in [Locked decisions](#9-locked-decisions).

## 2. Locked tech stack and architecture

- **Repo:** `https://github.com/Hamani-Aymen/formline` (public, MIT license).
- **Backend (`/server`):** Node.js 26.15.1, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, no `any`), Express 5.3.0, PostgreSQL 16, Prisma ORM 7.10.1, Zod for all request validation, Argon2id, server-side sessions in `httpOnly` cookies, `cookie-parser`, `helmet`, `cors`, `express-rate-limit`, Vitest + Supertest.
- **Frontend (`/client`):** Angular 22.3.4 standalone components and signals, TypeScript 6.0.3, Tailwind CSS. Built into static assets and served by Express in production so the entire app deploys as **one container**.
- **Infra and deployment:** Multi-stage `Dockerfile` based on `node:26.15.1-bookworm-slim`, running as a non-root user, with a `HEALTHCHECK` against `GET /api/health`. The image build runs `prisma generate` because `server/generated/` is excluded from the Docker context. `docker-compose.yml` (local Postgres 16 + app), `.env.example`, `render.yaml` (Render Blueprint: Docker Web Service + Managed PostgreSQL), GitHub Actions CI (`.github/workflows/ci.yml`: typecheck, lint, build, API tests, `docker build`, `npm audit`, gitleaks), `.github/dependabot.yml`, and `.github/pull_request_template.md`. The runtime image contains the Prisma CLI incidentally, through an optional peer dependency. A Prisma CLI invocation (`migrate status`) was observed to fail in the image as built (OpenSSL missing, non-root user cannot write engine files). The image is not a validated migration runner. Production migration delivery is a separate decision.

Exact package pins, Prisma 7 setup, and security defaults are in [Locked decisions](#9-locked-decisions).

## 3. Agent rules

See [AGENTS.md](AGENTS.md) and [PRINCIPLES.md](PRINCIPLES.md).

- Strict TypeScript everywhere (`strict: true`, `noUncheckedIndexedAccess: true`, no `any`, no suppressed errors).
- Never run `git commit`, `git push`, or production database migrations automatically. Present diffs for manual human review and commit.
- Validate every API payload with Zod. Owner-scoped form and response requests return `404` when the resource does not exist or does not belong to the authenticated user. Those two cases must be indistinguishable to the caller. Other authorization failures on an owned resource keep their explicitly defined status and error code.
- Keep UI minimal, fast, and Tally-inspired: white canvas, crisp typography, generous whitespace, subtle borders, zero clutter.
- Work one milestone at a time. Verify typecheck, lint, build, and tests before finishing each milestone. Do not claim a check passed unless that run was actually seen.

## 4. Data model

IDs use Prisma `uuid(7)`.

- `User`: `id`, `email` (unique, stored trimmed and lowercased), `name`, `passwordHash`, `createdAt`
- `Session`: `id`, `userId` (FK → User, cascade), `tokenHash` (unique SHA-256 of the bearer token), `createdAt`, `lastSeenAt`, `expiresAt`
- `Form`: `id`, `userId` (FK → User, cascade), `formSlugId` (required, unique, FK → FormSlug, `ON DELETE RESTRICT`), `title`, `description?`, `status` (`DRAFT` | `PUBLISHED`), `thankYouMessage`, `createdAt`, `updatedAt`
  - `Form` has no `slug` string column. The public slug lives only on `FormSlug`. See [ADR-001](docs/adr/ADR-001-public-form-slugs.md).
  - Every form points at exactly one `FormSlug` row. That foreign key is the only relationship between the two tables.
- `FormSlug`: `id`, `slug` (unique), `reserved` (boolean)
  - This table is the only slug identity and uniqueness namespace.
  - `FormSlug` has no `formId` back-reference and no `ACTIVE` / `RETIRED` state.
  - Demo reserved slugs: `product-feedback-survey`, `beta-waitlist`, with `reserved = true`.
  - Migration SQL `CHECK`: `reserved = (slug IN ('product-feedback-survey', 'beta-waitlist'))`. The two canonical slugs are always reserved, and every other slug is unreserved.
  - `slug` and `reserved` are immutable after insert. The update trigger rejects a change only when `slug` or `reserved` is distinct from the stored value (`IS DISTINCT FROM`). An upsert that writes the same `slug` and `reserved` succeeds.
  - A `FormSlug` row that no `Form` references is unlinked. For an ordinary slug, unlinked means retired.
  - `Form.formSlugId` `ON DELETE RESTRICT` blocks deleting a referenced slug row. It does not block deleting an unlinked slug row.
  - Migration SQL rejects `DELETE` and `TRUNCATE` on `FormSlug`, including unlinked rows. `TRUNCATE` does not fire `ON DELETE` triggers, so the table also has a `BEFORE TRUNCATE` reject trigger. Slug rows stay occupied, so a slug cannot be reused.
  - PostgreSQL `CHECK` constraints cannot be deferred. This schema does not use deferred checks or a circular `FormSlug.formId` link.
- `FormField`: `id`, `formId` (FK → Form, cascade), `type` (`SHORT_TEXT` | `LONG_TEXT` | `EMAIL` | `NUMBER` | `MULTIPLE_CHOICE` | `CHECKBOXES` | `DROPDOWN` | `RATING` | `HEADING`), `label`, `placeholder?`, `required` (boolean), `options` (Json?, `string[]` for choice/dropdown fields), `order` (Int), `seedKey?` (unique per form when present)
- `Submission`: `id`, `formId` (FK → Form, cascade), `answers` (Json, keyed by `fieldId`), `fieldsSnapshot` (Json, immutable copy of the fields at submit time), `submittedAt`, `seedKey?` (unique per form when present)

Public slug rules:

- `/f/:slug` and `GET /api/public/forms/:slug` resolve by unique `FormSlug.slug`, then join to the `Form` whose `formSlugId` equals that row. No matching form returns `404`.
- `GET /api/forms` and `GET /api/forms/:id` return the slug from `FormSlug`.
- Public lookup succeeds only when that joined form exists and is `PUBLISHED`. An unlinked slug, including a retired ordinary slug and an unlinked reserved demo slug, returns `404`.
- PostgreSQL unique constraint `FormSlug.slug` is the only uniqueness namespace for reserved, active, and retired slugs.
- Ordinary create order in one transaction: insert a new `FormSlug` with `reserved = false`, then insert `Form` with `formSlugId`. There is no reverse update.
- Only seed may attach a form to an existing reserved `FormSlug` row. Ordinary creates and duplicates always insert a new `FormSlug` row.
- On a `FormSlug.slug` unique conflict, roll back and retry the whole transaction with a new suffix. Do not continue inside an aborted transaction. Retry at most 8 times. Do not retry unrelated database errors.
- Requested slug derivation: NFD, remove combining marks matching `\p{M}`, trim, lowercase, replace each run of characters outside `[a-z0-9]` with `-`, collapse repeated hyphens, trim hyphens. An empty result becomes `form`. `café` becomes `cafe`. Titles with no ASCII letters or digits after that, including non-Latin titles, become `form`. Password hashing still uses NFC and is a separate rule. In JavaScript, the combining-mark removal is `replace(/\p{M}/gu, '')`.
- NFD does not decompose letters such as `ł`, `ø`, `ß`, `æ`, or `đ`. Those characters are then replaced like any other non-`[a-z0-9]` character. `Łódź` becomes `odz`. `Straße` becomes `stra-e`. This MVP does not add a transliteration map.
- The final slug, including any suffix, is at most 64 characters. If a suffix is needed, shorten the base so `base-suffix` fits, then trim a trailing hyphen on the base.
- If the requested slug is taken, reserved, or retired, append `-` plus 4 lowercase alphanumeric characters from a CSPRNG. Retry at most 8 times, then reject the create.
- Concurrent creates use the same whole-transaction retry bound after a `FormSlug.slug` unique conflict.
- Ordinary creates and duplicates cannot use a reserved slug.
- A form slug is fixed at creation. `PUT /api/forms/:id` does not change it.
- Deleting an ordinary form deletes the form. The `FormSlug` row stays, unlinked, and that slug is never reused. An old public URL must not later open a different form.
- A form is canonical when its linked `FormSlug.reserved` is `true`. Application code identifies canonical forms that way. It does not match by title or slug string.
- Canonical forms stay published and cannot be deleted or unpublished. They remain editable. Other demo-owned forms can still be unpublished or deleted. If a canonical form is missing from the database, reseed recreates it on the reserved `FormSlug` row.
- `DELETE /api/forms/:id` and any `PUT /api/forms/:id` that sets `status` away from `PUBLISHED` reject a canonical form with HTTP `403` and error code `CANONICAL_FORM_PROTECTED`. Ownership enforcement, the form `FOR UPDATE` lock, and the canonical check belong to the same transaction. The handler establishes ownership first. A non-owner, and a request for a missing form, get `404`. Those responses must not reveal whether a form is canonical. The handler never returns `CANONICAL_FORM_PROTECTED` from a check that ran before ownership is established. The canonical check then runs after the form `FOR UPDATE` lock.
- This protection is application-level. The database does not enforce it.
- Deleting a form cascades to its fields and submissions, including extra visitor submissions on that form. Reseed does not delete submissions.
- A future user-delete cascade may delete forms. Database triggers reject `DELETE` and `TRUNCATE` on `FormSlug`. Unlinked slug rows remain occupied.
- Duplicate creates a new form with its own globally unique slug and new field ids. The new `FormSlug` has `reserved = false`, the duplicate starts as `DRAFT`, and `isCanonical` is `false`. Duplicating a canonical form does not copy canonical protection.
- Milestone 1 inserts the two reserved `FormSlug` rows and the seed forms. Reserved-slug rejection on create is enforced when the first create route lands in Milestone 2.

Field and submission integrity:

- `PUT /api/forms/:id` matches existing fields by `id` and keeps those ids. A new field omits `id`; the server generates a new `uuid(7)`. Fields omitted from the payload are deleted.
- `PUT` rejects a supplied field `id` that belongs to another form, rejects a supplied `id` that does not already belong to this form, and rejects duplicate field ids in the same payload. A client-supplied id for a new field is rejected.
- `PUT /api/forms/:id` locks the parent `Form` row with `SELECT … FOR UPDATE`, then reads and writes that form's fields in the same transaction.
- Canonical seed fields use fixed ids and stable `seedKey` values. Reseed upserts those fields by id.
- If a canonical demo form was hard-deleted, reseed recreates the form, reattaches the reserved slug, and recreates the canonical fields with the same fixed ids.
- PostgreSQL default isolation is Read Committed. Two successive reads in one transaction can see different committed data, so one transaction alone does not freeze a field definition.
- Submission locks the parent `Form` row with `SELECT … FOR SHARE`, then loads the published form and all of its fields as one definition. After the lock, it re-checks that the form is still `PUBLISHED`. Validation and `fieldsSnapshot` reuse that exact in-memory definition.
- Concurrent `PUT` and submission serialize on that parent `Form` row. `FOR SHARE` lets submissions proceed together. `FOR UPDATE` on `PUT` waits for in-flight submissions and blocks new ones until the edit commits.
- `fieldsSnapshot` contains field `id`, `type`, `label`, `placeholder`, `required`, `options`, and `order` as they existed at submit time.
- Respondent submissions are immutable. Form edits, reorders, and field deletes do not change stored answers or snapshots.
- Seed restoration may update only the ten canonical sample submissions identified by `seedKey`.
- Responses and CSV export read `fieldsSnapshot`.
- CSV column identity is `(fieldId, snapshot label, type)`. A field whose type changed has a column for each type, so an older answer is never shown under a different type.
- CSV headers use the snapshot label. If two columns would share a display label, later columns append ` (2)`, ` (3)`, and so on, in column order.
- Header order is current fields in current `order`, then `(fieldId, snapshot label, type)` triples that appear only in older snapshots.
- Historical-only columns are ordered by the earliest submission where that triple appears: `submittedAt` ascending, then submission `id` ascending, then that snapshot's field `order`.

The full schema is created in Milestone 1 because the Milestone 1 seed creates users, forms, fields, and submissions. Login creates sessions.

## 5. Feature requirements

Keep the four milestones below. Do not split Milestone 1 into M1a, M1b, and M1c. Implement each authorized slice as a vertical module: that module's API, UI when the module has UI, tests, and deterministic checks land together. Do not build all backend first and all frontend later. Review each vertical module on its own, then do one last review of the whole milestone.

### Milestone 1 — Foundation, auth, seed and CI

Milestone 1 stays one milestone. Implement it as three vertical modules, in this order. Each module needs its own owner authorization. Docs OK is not module OK. Review each module, then do one last review of the whole milestone. CI starts in module 1 and expands with modules 2 and 3.

Public form filling is out of scope for Milestone 1. The finished Milestone 1 app is still one container: Express serves the built Angular app.

#### Module 1 — Platform and Persistence Foundation

- Scaffold `/server`, `/client`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `render.yaml`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `.github/pull_request_template.md`. `AGENTS.md` already exists.
- Pin the locked runtime, framework, and dependency versions. Configure Prisma 7, generate the client, and create the full schema, including the hand-written `FormSlug` migration.
- `GET /api/health` is readiness: the process is up and the database responds. Docker `HEALTHCHECK` uses this endpoint. This MVP has no separate process-only liveness endpoint.
- Module 1 Docker image runs the server as a non-root user, generates the Prisma client during build, and uses that health check. The Angular production build and production CSP land in module 3.
- Initial CI, Dependabot, and the PR template.
- Review: schema, migration, application startup, database connectivity, Docker, and initial CI.

#### Module 2 — Demo Data and Seed Lifecycle

- Idempotent seed (`server/prisma/seed.ts`): creates demo account `demo@formline.app` / `FormlineDemo2026!` with **2 realistic published forms**:
  1. _Product Feedback Survey_ (slug `product-feedback-survey`, 6 varied sample submissions)
  2. _Beta Waitlist_ (slug `beta-waitlist`, 4 sample submissions)
- Seed follows the seed contract: Read Committed, reserved-slug insert and lock, canonical form lock, concurrent recreate, preservation of extra demo data and non-demo users, and restoration of canonical forms to `PUBLISHED`.
- Write the shared password helper in this module: Unicode NFC, Argon2id hashing with the locked parameters, and password verification. Seed uses that helper for the demo password. If reseed replaces the demo password hash, it deletes existing demo sessions.
- Review: fixtures, idempotency, transaction isolation, concurrency, preservation, and restoration.

#### Module 3 — Authentication and Authenticated Application Shell

- Auth endpoints: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- Password validation, blocklist, server-side PostgreSQL sessions, cookie security, Origin validation, `X-Formline-Request`, and rate limiting.
- Register, login, and dummy unknown-email verification import the module 2 password helper. Module 3 must not copy NFC, Argon2id hashing, or verification.
- Protected routes return `401` when the session is missing, invalid, expired, or idle.
- Frontend: Clean Login and Register pages. Register shows **At least 15 characters**. Login has a 1-click **"Use Demo Account"** button that prefills the demo credentials and does not auto-login. Protected `/dashboard` shell with Logout. A `401` from `POST /api/auth/login` shows the generic login error and leaves the client on `/login`. It does not use the signed-out redirect that sends other routes to `/login`.
- Add the Angular production build to the Docker image and enable the production CSP that works with that built app.
- API tests for health, register/login/me/logout, and the Milestone 1 security checks in [docs/ai/M1-verification.md](docs/ai/M1-verification.md).
- Review: authentication security, session lifecycle, UI behavior, route protection, Docker client build, CSP, and logout.

### Milestone 2 — Form builder and forms API

- Forms CRUD API (all authenticated and owner-scoped):
  - `GET /api/forms` (list user's forms with response counts, public slug from `FormSlug`, and server-derived `isCanonical` from `FormSlug.reserved`)
  - `POST /api/forms` (create blank form with a globally unique slug)
  - `GET /api/forms/:id` (get form + ordered fields + public slug from `FormSlug` + server-derived `isCanonical` from `FormSlug.reserved`; a missing form or a non-owner gets `404`)
  - `PUT /api/forms/:id` (lock the form row, then update title, description, thankYouMessage, status, and full ordered fields list atomically; existing fields keep their ids; new fields omit `id`; reject foreign, unknown, or duplicate field ids; reject unpublish of a canonical form (`isCanonical`); a missing form or a non-owner gets `404`)
  - `POST /api/forms/:id/duplicate` (clone form + fields as DRAFT with a new globally unique slug and new field ids; the new `FormSlug` has `reserved = false` and `isCanonical` is `false`)
  - `DELETE /api/forms/:id` (delete the form and cascade fields and submissions; leave the `FormSlug` row in place; reject delete of a canonical form (`isCanonical`); a missing form or a non-owner gets `404`)
- Frontend Builder (`/forms/:id/edit`):
  - Minimal Notion/Tally document canvas: inline editable form title and description.
  - Add blocks via `+ Add block` button or `/` slash-command menu (all 9 field types).
  - Per-block controls: inline label, placeholder, options editor (for choice/checkbox/dropdown), Required toggle, up/down or drag-and-drop reorder, duplicate, delete.
  - Editable Thank You message at the bottom.
  - If the session ends while autosaving (`401`), the builder keeps the edits on screen, stops sending, does not redirect to sign-in, and says the session ended. Try again first checks the session and that it is the same account, then saves; if another account is signed in, nothing is saved and the edits stay. Leaving the page asks for confirmation, and a check still in flight when the page is left saves nothing.
  - Top bar: Save status indicator, **Preview** modal/mode, **Publish / Unpublish** toggle, and **Copy public link** button once published. Canonical forms (`isCanonical`) have no Unpublish or Delete control.
- API tests for full Forms CRUD and ownership isolation. A missing form and User A's form both return `404` to User B. Those two responses must be indistinguishable.

### Milestone 3 — Public form submission, dashboard and responses

- Public API (no auth required, rate-limited):
  - `GET /api/public/forms/:slug` (joins `FormSlug` to `Form` through `Form.formSlugId`, returns the published form + ordered fields; `404` if draft, missing, retired, or reserved-unlinked)
  - `POST /api/public/forms/:slug/submissions` (locks the form row, loads one published field definition, validates required fields and types against that definition, stores answers and `fieldsSnapshot` from the same definition)
    - A `NUMBER` answer must be a finite JSON number; a whole number must also be a safe integer (at most 9007199254740991 in absolute value), so the stored value is the one the respondent typed. The client applies the same rule.
- Responses API (authenticated and owner-scoped):
  - `GET /api/forms/:id/submissions` (paginated/ordered list)
  - `GET /api/forms/:id/submissions/export.csv` (RFC-4180 CSV download; column identity is `(fieldId, snapshot label, type)`; historical columns follow earliest `submittedAt`, then submission `id`, then snapshot `order`; duplicate display labels get ` (2)`, ` (3)`, …)
    - CSV contract: comma delimiter, UTF-8 with a leading BOM, CRLF line ends, ISO 8601 UTC dates. A field that holds a comma, a quote, a semicolon, CR or LF is quoted. A text value (and a header) gets a leading `'` when its first character is a tab, CR or LF, or when its first character after any leading BOM, white space and control characters is `=`, `+`, `-` or `@`; numbers stay numbers. Checkbox answers are joined with `, `. Excel, Google Sheets and LibreOffice read it when imported as UTF-8 with a comma delimiter.
    - Size cap: the file may be at most 25 MiB of UTF-8 output, counted as it is built from database batches bounded by stored bytes (about 4 MiB of stored JSON per batch, at most 500 rows), and reading stops once the cap is passed. A larger export is refused with `413` and error code `EXPORT_TOO_LARGE` before any byte of the file is sent. The whole read uses one database snapshot.
- Frontend:
  - **Public Form Page (`/f/:slug`):** Clean, centered, mobile-responsive form with inline validation errors, loading state on submit, custom Thank You screen, and subtle "Built with Formline" footer.
  - **Dashboard (`/dashboard`):** Form cards/list showing title, Draft/Published badge, response count, last updated, "+ New Form" button, quick Edit / Responses / Copy Link / Duplicate / Delete actions. Copy Link stays available on a draft; after copying a draft's link the card shows "This form is a draft. Its public link will work after you publish it." Canonical forms (`isCanonical`) have no Delete or Unpublish action.
  - **Responses Page (`/forms/:id/responses`):** Summary stats (total responses, last submitted), clean responses table, empty state with Copy Link CTA (with the same draft note after copying a draft's link), and **Export CSV** button. When the export is refused as too large, the page says "This form has too many responses to export as one file."
- API tests for public submission validation (missing required, invalid email, draft rejection), CSV export, ownership checks, and historical submissions remaining readable from `fieldsSnapshot` after field edits or deletes. Owner-scoped submission and CSV requests return `404` for a missing form and for another user's form. Those two responses must be indistinguishable.

### Milestone 4 — Polish, docs and production deploy

- Polish empty states, loading skeletons, toast notifications, 404 page, and mobile responsiveness.
- Run seed safely on startup or via deploy release command so the demo account is always ready on live hosting.
- Write `README.md`: live demo link and credentials, product overview, architecture, local Docker run instructions, and testing instructions.
- Deploy live on **Render** using `render.yaml` and verify every flow on the live HTTPS URL.

## 6. Release checklist

1. **Live hosted URL** and demo credentials (`demo@formline.app` / `FormlineDemo2026!`).
2. **Public GitHub repo:** `https://github.com/Hamani-Aymen/formline`.
3. **README:** What Formline is, how it works, and what is planned next (conditional logic, custom themes, webhooks/email notifications, file uploads, team workspaces).

## 7. Seed contract

- Seed must run in one transaction at PostgreSQL Read Committed isolation. The Prisma interactive transaction sets that level explicitly. The later `FOR UPDATE` statement can then see a reserved slug row committed by a competing seed.
- If the stored demo password hash does not already verify, seed computes the replacement Argon2id hash with the shared password helper before that transaction starts. Password hashing stays outside the transaction. When seed replaces the hash, that same seed transaction updates the hash and deletes existing demo sessions.
- Seed first inserts the two reserved `FormSlug` rows with `INSERT … ON CONFLICT (slug) DO NOTHING`. It does not upsert those rows. A later statement in the same transaction locks them.
- Seed must not catch a unique violation and continue in the same transaction. PostgreSQL leaves that transaction aborted unless the error is handled through a savepoint.
- Seed then locks those reserved `FormSlug` rows with `SELECT … FOR UPDATE`, in slug order `beta-waitlist` then `product-feedback-survey`. Those rows exist even when a canonical form is missing, so two seed runs cannot both recreate the same fixture.
- After the slug locks, seed locks any existing canonical `Form` rows with `SELECT … FOR UPDATE`, in the same slug order, before updating canonical forms, fields, or the ten canonical sample submissions. A missing canonical form has no `Form` row to lock; seed recreates it on the reserved `FormSlug`.
- The `Form` `FOR UPDATE` locks serialize seed against public submissions that hold `FOR SHARE` on the same form rows. The `FormSlug` locks serialize concurrent seed runs.
- Natural keys:
  - Demo user: normalized email `demo@formline.app`
  - Form slugs: `FormSlug` rows `product-feedback-survey` and `beta-waitlist` with `reserved = true`
  - Forms: `Form.formSlugId` points at those reserved `FormSlug` rows
  - Fields: fixed canonical field ids, plus `seedKey` unique per form
  - Submissions: `seedKey` unique per form
- Canonical field ids and `seedKey` values stay stable across reseeds.
- Reseed restores the demo account so the canonical password `FormlineDemo2026!` verifies. If the stored hash verifies the demo password and is an Argon2id encoding with version 19 and the locked parameters (`m=19456,t=2,p=1`), leave it unchanged. Otherwise replace it with a hash in the locked format.
- If reseed replaces the demo password hash, delete existing demo sessions in the same seed transaction as the hash update. After that, a previously issued demo session cookie cannot access a protected route and receives `401`.
- Reseed restores the two canonical forms, including properties, publication status, and canonical fields upserted by fixed id. Restoration sets those forms back to `PUBLISHED`. It restores the 6 + 4 canonical submissions identified by `seedKey`, including their `fieldsSnapshot`.
- If a canonical demo form is missing, reseed recreates it, points the new form at the existing reserved `FormSlug` row, and recreates the canonical fields with the same fixed ids.
- Reseed does not delete extra demo-owned forms, extra fields on the canonical forms, or extra submissions, including extra submissions on the two canonical forms.
- There is no demo form-count cap and no expiry for visitor-created demo forms.
- Seed may touch only demo-owned fixture data. Non-demo users and their records stay unchanged.
- Milestone 4 may run this seed on deploy. It must remain demo-only.

## 8. Demo account rules

The demo credentials are public sandbox credentials. See [SECURITY.md](SECURITY.md).

- The demo user is a normal form owner, not an administrator.
- Visitors share one demo account and the same demo data. Demo-owned forms and submissions are visible to anyone using the public credentials. Do not enter confidential information.
- The demo user can use the product within its own forms, including editing the two canonical demo forms.
- The demo user cannot unpublish or delete `product-feedback-survey` or `beta-waitlist`. Those public URLs stay available.
- The demo user can unpublish or delete other demo-owned forms.
- The demo user cannot change its email, change its password, or delete itself.
- The demo user cannot read or modify another user's data.
- **Use Demo Account** prefills credentials. It does not sign the user in automatically.

## 9. Locked decisions

### Versions

Pin exact versions. Do not use ranges. Do not install Prisma 8 release candidates.

- Node.js `26.15.1`
- Angular `22.3.4`
- TypeScript `6.0.3`
- Express `5.3.0`
- `prisma` `7.10.1`
- `@prisma/client` `7.10.1`
- `@prisma/adapter-pg` `7.10.1`
- `pg` `8.23.1`
- `@types/pg` `8.23.1`
- `argon2` `0.45.3`
- `dotenv` `18.0.10` if dotenv is used
- PostgreSQL `16`
- Docker base image `node:26.15.1-bookworm-slim`
- Recorded image digest after the owner pull: `sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214`
- Milestone 1 `Dockerfile` pins `FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214`

Direct dependencies are declared with exact versions in the `server/` and `client/` manifests. The `.npmrc` files set `save-exact=true` for future dependency saves and `engine-strict=true` for npm engine enforcement. Lockfiles pin the resolved trees. Both manifests declare `engines.node` `26.15.1`. The refusal on another Node (`EBADENGINE`, observed on 24.18.0) was verified in both `server/` and `client/`. `@angular/cli` and `@angular/build` are `22.3.2`, while the Angular framework packages are `22.3.4`.

`server/package.json` overrides `effect` to `3.22.6` under `@prisma/config` only (GHSA-7589-6fvf-x4pw: `@prisma/config@7.10.1` pins `3.20.0`). Remove the override once the locked Prisma version no longer pins a vulnerable `effect`.

If Node 26 fails on Render with native addons or Prisma, stop and ask the owner before changing the runtime pin.

Dependabot must ignore Prisma 8 major upgrades. Milestone 1 adds `.github/dependabot.yml`.

TypeScript uses `strict: true` and `noUncheckedIndexedAccess: true`. ESLint treats `@typescript-eslint/no-explicit-any` as an error.

CI runs typecheck, lint, build, API tests, a `docker build`, `npm audit`, and gitleaks against a disposable PostgreSQL 16 database. Milestone 1 adds `.github/pull_request_template.md`.

API tests use one freshly created disposable PostgreSQL 16 database per CI run. Tests create unique data, including emails and form titles. They never `TRUNCATE`. `TRUNCATE User CASCADE` or `TRUNCATE Form CASCADE` does not remove `FormSlug` rows, because `Form` references `FormSlug` and `FormSlug` does not reference `Form`. Leftover slug rows then collide with later tests. A cleanup that includes `FormSlug` fails on the reject trigger. Rolling back one transaction per test isolates a case only when the code under test uses that same transaction-scoped client. An HTTP test server with its own Prisma pool does not join an outer test transaction. API tests run only against a database named `formline_test` (`TEST_DATABASE_URL`: `postgresql:` or `postgres:` scheme, loopback host). There is no bypass flag, and the development database is never written by tests. `formline_test` keeps the canonical `FormSlug` rows permanently. `npm run test:reset` is owner-run and restricted to `formline_test`. Resetting any other database is a separate destructive operation that needs explicit owner approval and verification of the target.

The Docker build runs `prisma generate` inside the image.

### Prisma 7

- PostgreSQL uses the driver adapter: `@prisma/adapter-pg` and `pg`
- Server package is ESM (`"type": "module"`)
- Config file: `server/prisma7.config.ts`
- Config import for this Prisma 7-only repo: `prisma/config`
- Milestone 1 must confirm `npx prisma generate` loads `prisma7.config.ts`. If it does not, stop and ask
- `Form.formSlugId` is required, unique, and references `FormSlug.id`. `FormSlug` has no reverse `formId`. PostgreSQL `CHECK` constraints cannot be deferred, so this schema does not rely on deferred checks.
- `FormSlug` delete, truncate, slug mutation, reserved mutation, and reserved-slug membership are enforced in migration SQL. Prisma schema alone does not express those triggers.
- Those triggers and the reserved-slug `CHECK` live in a hand-written Prisma migration. Prisma does not generate trigger SQL. Milestone 1 creates that migration with `--create-only`, then edits the SQL before applying it.
- Milestone 1 must apply migrations to an empty PostgreSQL 16 database and confirm the `FormSlug` triggers and reserved-slug `CHECK` exist afterwards.
- Generated client output: `server/generated/prisma`
- `server/generated/` stays out of git and out of the Docker build context. The image build generates the client.
- Construct `PrismaClient` with `PrismaPg`. Bare `new PrismaClient()` is invalid
- The seed interactive transaction sets `isolationLevel` to Read Committed

### Passwords

- Minimum 15 characters, maximum 128 characters
- No composition rules
- Normalize with Unicode NFC before length check, blocklist check, hashing, and verification
- Count length in Unicode code points after NFC
- Compare the whole password against a local common-password blocklist
- Ordinary users cannot register or change to `FormlineDemo2026!`
- Hash with Argon2id using the `argon2` package
- Milestone 1 module 2 writes one shared password helper. It owns Unicode NFC normalization, Argon2id hashing with the locked parameters, and password verification. Seed, register, login, and dummy unknown-email verification use that helper. Later modules import it. They do not copy NFC, hashing, or verification. Password length checks and the common-password blocklist stay separate authentication policy checks.
- Baseline parameters: memory 19456 KiB, time cost 2, parallelism 1, then benchmark on the deploy host
- If the email is unknown at login, still run a dummy Argon2 verify
- Milestone 1 must prove `argon2@0.45.3` installs and hashes on Node 26.15.1 in local development and in the Docker image

### Sessions

- Opaque server-side sessions stored in Postgres
- Bearer token: CSPRNG, 32 bytes
- Store only the SHA-256 hash of the token
- Row id uses `uuid(7)` and is never the bearer token
- Issue a new session token on login
- Logout deletes that session and clears the cookie
- Auth checks reject expired or idle sessions and delete those session rows when they are encountered
- A protected route returns `401` when the session is missing, invalid, expired, or idle. Public routes stay unauthenticated.
- `401` responses send no `WWW-Authenticate` header. This is a known deviation from RFC 9110, accepted because sessions use cookies, no registered cookie authentication scheme exists, a Bearer challenge would be misleading, and a `Basic` challenge can make browsers show a login dialog.
- This MVP has no password-change or account-disable endpoint for ordinary users. If either endpoint is added later, it must revoke that user's sessions
- Absolute lifetime: 7 days
- Idle timeout: 24 hours, never beyond the absolute lifetime
- Update `lastSeenAt` only when the stored value is older than 5 minutes
- Production cookie name: `__Host-formline_session`
  - `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`
- Local HTTP cookie name: `formline_session`
  - `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Secure`
- No tokens in `localStorage`

### Request security

- Production serves Angular and Express from one origin. Do not enable credentialed CORS in production
- Local Angular dev origin is allowlisted with credentials
- State-changing requests require a matching `Origin`. Missing, `null`, or foreign `Origin` returns `403`
- Angular sends `X-Formline-Request: 1` on mutating API calls
- Express returns `403` for a state-changing API request that lacks `X-Formline-Request: 1`
- No state change on GET
- Login rate limit: 10 failed attempts per 15 minutes per IP. Successful logins do not count. A limited login returns `429`
- Account-level login throttle: 10 failed attempts per 15 minutes per `(IP, normalized email)`. A limited pair returns `429`. This records the owner rule that one client must not lock `demo@formline.app` for every other visitor
- Known limitation: with the same 10 failures / 15 minutes thresholds, one IP attacking one email reaches the IP limit at the same time as the pair limit. The pair throttle therefore does not add a separate blocking threshold under those equal numbers. Guessing spread across many IPs is also not capped. There is no global account lockout, because that would let anyone lock the shared demo account
- Argon2id protects stored password hashes against offline cracking. Online guessing is limited by password length and the login throttles
- Register rate limit: 5 attempts per hour per IP. A limited register returns `429`
- Register returns `409` when the normalized email is already taken. That discloses whether an email is registered. Login unknown-email and wrong-password responses stay generic and return `401`. A generic register response can be reconsidered after the MVP, when email verification is in scope.
- Rate-limit counters live in process memory. This matches one container. A restart clears counters
- Express `trust proxy` is configured from `TRUST_PROXY_HOPS`. Production default: `1`. Local default: `false`. Verify live `X-Forwarded-For` behavior during the Milestone 4 Render deploy
- JSON body limit: 100kb on auth routes. A larger auth body returns `413`
- Failed Zod validation returns `400`. Password length and blocklist failures also return `400`
- `helmet` enabled, including a CSP that works with the built Angular app
- API errors never return stack traces
- Logs never contain passwords, cookies, session tokens, or raw session ids

Module 3 failure statuses:

| Failure                                                            | Status                                |
| ------------------------------------------------------------------ | ------------------------------------- |
| Missing, invalid, expired, or idle session on a protected route    | `401`                                 |
| Wrong login password or unknown login email                        | `401` with a generic body             |
| Missing, `null`, or foreign `Origin` on a state-changing request   | `403`                                 |
| Missing `X-Formline-Request: 1` on a state-changing API request    | `403`                                 |
| Auth JSON body larger than 100kb                                   | `413`                                 |
| Failed Zod validation, password length, or blocklist               | `400`                                 |
| Login or register rate limit                                       | `429`                                 |
| Register with an email that already exists                         | `409`                                 |
| Missing owner-scoped resource, or a resource owned by another user | `404`                                 |
| Owner delete or unpublish of a canonical form                      | `403` with `CANONICAL_FORM_PROTECTED` |

## 10. Resolved operational decisions

- Render `trust proxy`: `TRUST_PROXY_HOPS`, default `1` in production and `false` locally. Confirm live `X-Forwarded-For` behavior during the Milestone 4 Render deploy
- Account-level login throttling: 10 failed attempts per 15 minutes per `(IP, normalized email)`, stored in process memory
- Security contact: GitHub Private Vulnerability Reporting only. No email address in [SECURITY.md](SECURITY.md)
- GitHub Private Vulnerability Reporting and ruleset protection for `main` and `develop` are owner settings. They do not block Milestone 1
- After Milestone 1 CI exists and is stable, requiring those CI checks on `main` and `develop` is an owner GitHub setting

## 11. Milestone 1 verification

See [docs/ai/M1-verification.md](docs/ai/M1-verification.md). Actual results and PASS/FAIL stay empty until the owner runs the checks.
