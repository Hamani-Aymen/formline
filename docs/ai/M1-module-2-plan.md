# Milestone 1, Module 2 plan: Demo Data and Seed Lifecycle

Status: **PLAN ONLY. No `src/` code, schema, migration, or dependency change is authorized by this document.** Implementation needs a separate owner approval after this plan is reviewed.

Branch: `feat/m1-module-2-seed-lifecycle` (from `develop` at `6a1319e`).

## 1. Classification and documents

- **Non-trivial.** It adds a cross-cutting helper that Module 3 imports, a seed with concurrency and locking rules, and touches the session table.
- **Verification document:** `docs/ai/M1-verification.md` (Module 2 rows). The `docs/ai/` directory has no `ECA-NNN-verification.md` files, and Milestone 1 already uses `M1-verification.md`. Owner confirm: keep using it instead of creating `ECA-NNN`.
- **Contracts that decide behavior:** `SPEC.md` Module 2 (line ~121), the data model and slug rules (lines ~40 to 100), section 7 "Seed contract", the password rules (line ~287), `ADR-001`.
- No new dependency. No schema or migration change.

## 2. Scope

In scope:

1. Shared password helper (NFC, Argon2id with locked parameters, verify).
2. Idempotent seed for the demo user, two canonical forms, their fixed-id fields, and ten canonical sample submissions.
3. Seed tests on `formline_test`, including real PostgreSQL concurrency, lock and rollback tests.
4. Module 2 rows of `M1-verification.md`.

Out of scope (Module 3 or later): auth routes, login and register UI, cookies, the common-password blocklist, password length policy, dummy unknown-email verify, ordinary form creation, slug suffix retry, any HTTP route, Docker or deploy-time seeding (Milestone 4).

## 3. Facts verified from the checkout

| Fact | Source |
| ---- | ------ |
| `argon2.verify` **throws** `TypeError` on a malformed stored hash (`not-a-hash`, empty string); it does not return `false` | Node one-liner run in `server/`, 2026-12-20 |
| `@prisma/adapter-pg@7.10.1` maps SQLSTATE `23505` to `UniqueConstraintViolation` with `constraint: { index: error.constraint }` and keeps `originalCode` | `server/node_modules/@prisma/adapter-pg/dist/index.js` (`mapDriverError`) |
| The same adapter has **no case for `23514`**. It falls to `default` and returns `kind: "postgres"` with `code`, `message`, `detail`. The `constraint` name is dropped | same file, `default` branch |
| The Prisma client exposes `isolationLevel: 'ReadCommitted'` for interactive transactions | `server/generated/prisma/internal/prismaNamespace.ts` |
| The reserved-slug `CHECK` is a single SQL expression in the init migration | `20261219120000_init/migration.sql` line 119 |
| `tsconfig.json` and `tsconfig.build.json` include only `src/**/*.ts`. `eslint.config.js` uses `projectService` | `server/` configs |
| `formline_test` already holds the two canonical `FormSlug` rows, permanently (delete and truncate triggers) | `M1-verification.md` notes |
| Existing tests run serially (`fileParallelism: false`) against `requireTestDatabaseUrl()` | `server/vitest.config.ts`, `form-slug.test.ts` |
| The local Compose PostgreSQL 16 container was up and healthy | `docker compose ps` |

Not yet verified (must be proven during implementation, not assumed): what `PrismaClientKnownRequestError` looks like for a `23505` raised inside `$queryRaw` or `$executeRaw` in an interactive transaction (`code`, `meta`). It is only needed for diagnostics in Module 2, because the seed never catches and continues.

## 4. Design

### 4.1 Password helper: `server/src/password.ts`

Exports, and nothing else:

- `hashPassword(plain: string): Promise<string>`: NFC normalize, then `argon2.hash` with `argon2id`, `memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`.
- `verifyPassword(hash: string, plain: string): Promise<boolean>`: NFC normalize, then `argon2.verify`.

Open design point (owner decision D4): `verifyPassword` lets the `TypeError` for a malformed hash propagate (strict). The seed treats a malformed stored hash as "does not verify" by catching only that case. Alternative is catching inside the helper. Recommendation: strict helper, seed handles it. Module 3 login would then also have to decide for malformed rows. A strict helper surfaces a corrupt row instead of hiding it.

The existing `argon2.test.ts` keeps its direct parameter check. The new `password.test.ts` proves: NFC equivalence, correct/incorrect verify, encoded-string prefix `$argon2id$v=19$m=19456,t=2,p=1$`, and the malformed-hash behavior.

### 4.2 Seed layout (owner decision D1)

`SPEC.md` names `server/prisma/seed.ts`. That path is outside `tsconfig.json`, `tsconfig.build.json` and the declared lint project, so `typecheck`, `build` and `eslint` (`projectService`) would not cover it or would error on it. Options:

- **A (recommended):** put the logic in `server/src/seed/` (typechecked, linted, testable, compiled into `dist/`), and keep `server/prisma/seed.ts` as a two-line entry that calls it, only if Prisma's `migrations.seed` needs that path. This needs a one-line `SPEC.md` wording update (owner OK).
- **B:** keep everything in `server/prisma/seed.ts` and add `prisma/**/*.ts` to `include` in `tsconfig.json`. Tests import from `../prisma/seed.js`. The Docker build (`tsc -p tsconfig.build.json`) would also need `prisma/seed.ts` added for Milestone 4 deploy seeding.

Either way: `runSeed(prisma: PrismaClient): Promise<SeedResult>` takes the client as a parameter so tests run it on `formline_test` and never import `DATABASE_URL`. A thin CLI entry reads `DATABASE_URL` through `readEnv`. Run command: `npm run seed` in `server/` (owner decision D2: npm script only, or also `prisma db seed` through `migrations.seed` in `prisma7.config.ts`).

### 4.3 Seed algorithm

Pre-transaction (hashing is never inside the transaction):

1. Read the demo user's current `passwordHash` (call it `observed`, or none).
2. If `observed` exists, `verifyPassword(observed, DEMO_PASSWORD)`; a `TypeError` counts as not verifying.
3. If there is no user or it did not verify, compute `replacement = hashPassword(DEMO_PASSWORD)`.

Transaction (`prisma.$transaction`, `isolationLevel: ReadCommitted`, explicit `maxWait` and `timeout`, decision D6 below), in this exact order:

1. Assert `current_setting('transaction_isolation') = 'read committed'`, else throw. Defense in depth: PostgreSQL's default is already Read Committed, so a test cannot tell "set" from "default".
2. `INSERT INTO "FormSlug" (id, slug, reserved) VALUES (...) ON CONFLICT (slug) DO NOTHING` for the two slugs. Not an upsert. The ids are client-generated UUIDs (the raw insert bypasses Prisma's `uuid(7)` default).
3. `SELECT ... FOR UPDATE`, **one statement per slug**, in order `beta-waitlist` then `product-feedback-survey`. One statement per slug is chosen over `IN (...) ORDER BY` so the acquisition order is explicit and auditable.
4. Demo user, after the slug locks (so two first-run seeds serialize here and cannot hit `User.email` uniqueness against each other):
   - Re-read the user under the transaction.
   - Absent: create it with `replacement`.
   - Present and its hash still equals `observed`, and `observed` verified: leave the hash unchanged.
   - Present and its hash still equals `observed`, and `observed` did not verify: update the hash to `replacement` and `deleteMany` that user's sessions, in this same transaction.
   - Present but its hash differs from `observed` (a concurrent seed or other writer changed it after step 1): throw `SeedStaleHashError`. The transaction rolls back and `runSeed` redoes the pre-transaction check, at most 3 attempts total (decision D5). This avoids hashing inside the transaction.
5. For each canonical slug, in the same order: `SELECT ... FROM "Form" WHERE "formSlugId" = $1 FOR UPDATE`. A missing form has no row to lock (the slug lock already covers it).
6. If an existing canonical form is owned by a user other than the demo user, fail loudly (decision D7). Non-demo users' data must stay unchanged.
7. Upsert each canonical form: title, description, `status = PUBLISHED`, `thankYouMessage`; create it on the reserved slug row if missing.
8. Upsert fields by fixed `id` (and set `seedKey`), then upsert the ten sample submissions by `(formId, seedKey)`, including `answers`, `fieldsSnapshot` and a fixed `submittedAt`.
9. Nothing is deleted except the demo user's sessions, and only on hash replacement. Extra forms, extra fields, extra submissions and other users are never touched.

Errors: no `try/catch` that continues after a database error inside the transaction (SPEC section 7). The only retry is the bounded stale-hash redo above, which restarts the whole run. There is no `FormSlug` slug retry in Module 2: seed uses `ON CONFLICT DO NOTHING`, so it never raises a slug unique violation. The carry-forward note "Module 2, slug retry" in `M1-verification.md` describes the ordinary form-create route, which SPEC places in Milestone 2 (product). See conflict C2.

Also from the adapter facts above: when the create route is built, `23505` can be attributed to `FormSlug_slug_key` through `constraint.index`, but `23514` cannot be attributed by name through Prisma, and a `23514` is not a concurrency conflict. It means the code tried to insert a reserved name as unreserved. That should be avoided up front by the "append suffix if requested slug is reserved" rule, not retried.

### 4.4 Fixtures (owner decision D3: content is not specified anywhere)

`SPEC.md` fixes only: titles, slugs, counts (6 and 4), `PUBLISHED`, stable `seedKey` and field ids. The following is a **draft proposal for the owner to approve or replace**, not a decision:

| Form | Draft fields (type) | Sample submissions |
| ---- | ------------------- | ------------------ |
| Product Feedback Survey | Heading (`HEADING`); Name (`SHORT_TEXT`, optional); Email (`EMAIL`, optional); Overall rating 1 to 5 (`RATING`, required); How often do you use it (`MULTIPLE_CHOICE`); Features you use (`CHECKBOXES`); Role (`DROPDOWN`); What should we improve (`LONG_TEXT`) | 6 varied, some optional fields empty |
| Beta Waitlist | Name (`SHORT_TEXT`, required); Email (`EMAIL`, required); Team size (`NUMBER`); Primary use case (`DROPDOWN`); Anything else (`LONG_TEXT`, optional) | 4 |

Also needed from the owner: form descriptions, `thankYouMessage` text, demo user `name`, rating scale (SPEC does not define it), and `submittedAt` policy (proposal: fixed constant timestamps so reseed restores identical rows). Fixed field ids are fixed UUID constants in code.

### 4.5 Indexes (owner decision D8)

Carry-forward asks to review `Session(userId)`, `Form(userId)`, `Submission(formId)`. Evidence for Module 2: the only query is `DELETE FROM "Session" WHERE "userId" = <demo>` on hash replacement, on a demo-sized table. Module 3 looks sessions up by `tokenHash` (already unique). Form list and response list queries land in later modules. **Recommendation: no index and no migration in Module 2**, record the decision, and revisit when the list queries exist and can be measured. Adding one needs a new migration, which is outside this slice's approved scope.

### 4.6 Tests (real PostgreSQL, `formline_test` only, no `TRUNCATE`)

Files (names follow decision D1): `password.test.ts`, `seed.test.ts` (and a small fixtures consistency test). Setup rule: the `formline_test` database already holds the two reserved slug rows. Tests reset demo state by deleting the demo user (cascade removes forms, fields, submissions, sessions). The `FormSlug` rows stay. That also produces the "canonical form missing" state.

| Test | Proves (M1-verification row) |
| ---- | ---------------------------- |
| First seed, then second seed, row counts and ids identical | Seed, Seed field keys, Demo reserved slugs, Canonical field ids |
| Extra demo form, extra field, extra submission (including on a canonical form) and a non-demo user exist; reseed leaves extras and the other user's rows byte-identical | Seed |
| Set a canonical form to `DRAFT`, reseed, `PUBLISHED` again | Canonical reseed status |
| Edit canonical field label and a canonical submission; reseed restores them, field ids and `seedKey` unchanged | Seed field keys |
| Hash already verifies: hash unchanged, an existing demo session survives | Demo session revoke (negative) |
| Replace hash with another valid Argon2id hash plus a session: after reseed password verifies and the session is gone | Demo session revoke |
| Malformed stored hash: treated as not verifying, replaced, sessions deleted | new row (see M1-verification) |
| Stored hash edited between pre-check and transaction (injected hook): stale-hash redo succeeds, or fails after 3 attempts | new row |
| Two `PrismaClient`s call `runSeed` concurrently with no demo user and no canonical forms: both resolve, exactly one demo user, exactly one form per reserved slug | Concurrent seed recreate |
| A separate `pg` client holds `FOR UPDATE` on `beta-waitlist` in an open transaction; seed starts, a poll of `pg_stat_activity` shows it waiting on a lock, then after release it completes | Seed slug lock |
| A separate client holds `FOR SHARE` on an existing canonical `Form` row; seed blocks until release | Seed form row lock |
| Insert-then-fail rollback: a forced failure after the hash update leaves hash and sessions unchanged | Demo session revoke (atomicity) |
| Seeded hashes match `^\$argon2id\$v=19\$m=19456,t=2,p=1\$` and verify with `FormlineDemo2026!` | Password hashing, Shared password helper |
| Fixture consistency: each submission's `answers` keys are field ids of its form and match the field type; `fieldsSnapshot` equals the canonical field list | Seed field keys |
| `SHOW transaction_isolation` assertion runs inside the seed | Seed isolation |

The "Seed isolation" row cannot be proven by an outside observer alone, because Read Committed is the PostgreSQL default. Plan: the in-transaction assertion plus a Prisma query-log check that the transaction was opened with `ISOLATION LEVEL READ COMMITTED`, if the adapter emits it. If it does not, the row stays "code-reviewed, not observable" and I will say so.

### 4.7 Manual verification (for the owner after implementation)

All from `C:\dev\formline\server`, Node 26.15.1, `docker compose up -d db`, `.env` set:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Essential. Then, optional against the dev database (writes demo rows to `formline`, not `formline_test`), run twice to see idempotency:

```powershell
npm run seed
npm run seed
```

I will not run these during the planning stage. The session grant allows terminal commands except git writes, but verification without code has nothing to run yet.

## 5. Owner decisions needed

| ID | Decision | Recommendation |
| -- | -------- | -------------- |
| D1 | Seed file location and tooling coverage (4.2) | A: logic in `server/src/seed/`, SPEC wording updated |
| D2 | `npm run seed` only, or also `migrations.seed` for `prisma db seed` | npm script only for now |
| D3 | Fixture content (4.4): fields, copy, rating scale, demo `name`, `submittedAt` policy | Approve or replace the draft |
| D4 | `verifyPassword` strict about malformed hashes | Strict, seed handles it |
| D5 | Stale-hash handling: rollback and redo, max 3 attempts | As written |
| D6 | Transaction `maxWait` and `timeout` (Prisma defaults are 2 s and 5 s, too short when waiting for in-flight submissions) | 10 s and 30 s |
| D7 | Existing canonical form owned by a non-demo user: fail loudly | Fail loudly |
| D8 | No new indexes in Module 2 | No indexes |
| D9 | Use `M1-verification.md` rather than a new `ECA-NNN` file | Use `M1-verification.md` |

## 6. Conflicts and gaps found (nothing was backfilled to justify code)

- **C1:** `SPEC.md` places the seed at `server/prisma/seed.ts`, outside the TypeScript and lint projects. See D1.
- **C2:** `M1-verification.md` "Carry-forward" says "Module 2, slug retry", but Module 2 has no code path that inserts an ordinary `FormSlug`. SPEC line 79 puts the first create route in Milestone 2. I propose rewording that bullet to "Milestone 2 create route" in the same doc change, with owner OK. It does not alter Module 1 facts.
- **C3:** `SPEC.md` does not define the `RATING` scale or the JSON shape of `answers` per field type. The draft fixtures assume the scalar for single values and `string[]` for `CHECKBOXES`, a number for `NUMBER` and `RATING`. The public submission route (later module) must define the same shapes, so this should be settled once.
- **C4:** `M1-verification.md` does not list the malformed-hash case or the stale-hash redo. I added rows for them (marked in the table).

## 7. Doc delta, reading and plain-language summary

Doc delta: this file added; `M1-verification.md` got three Module 2 rows (malformed hash, stale-hash redo, concurrent first run with no demo user). No SPEC, ADR or AGENTS change yet. D1 and C2 need owner OK first.

Reading: PostgreSQL [explicit locking](https://www.postgresql.org/docs/16/explicit-locking.html) (row-level `FOR UPDATE` / `FOR SHARE`), [INSERT ... ON CONFLICT](https://www.postgresql.org/docs/16/sql-insert.html#SQL-ON-CONFLICT), [Read Committed](https://www.postgresql.org/docs/16/transaction-iso.html#XACT-READ-COMMITTED), Prisma [interactive transactions](https://www.prisma.io/docs/orm/prisma-client/queries/transactions#interactive-transactions), the `argon2` npm package README.

Plain language: the seed first makes sure the two reserved slug rows exist, then takes a lock on them in a fixed order, so two seeds started together queue up instead of both creating the same form. Passwords are hashed before the transaction opens because hashing is slow and would hold locks. If the demo password hash has to change, the sessions of the demo user are deleted in the same transaction, so an old demo cookie stops working. Rejected: upserting the slug rows (breaks the lock-after-insert rule), catching a unique violation and continuing (a PostgreSQL transaction is dead after an error), hashing inside the transaction (long lock hold).
