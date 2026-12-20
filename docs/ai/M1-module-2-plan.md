# Milestone 1, Module 2 plan: Demo Data and Seed Lifecycle

Status: **PLAN ONLY (revision 2).** No `src/` code, schema, migration, or dependency change is authorized by this document. Implementation needs a separate owner approval that names this revision.

Branch: `feat/m1-module-2-seed-lifecycle`. Revision 1 is commit `b0694f3`. Revision 2 responds to two independent reviews (see section 8).

## 1. Classification and documents

- **Non-trivial.** It adds a cross-cutting helper that Module 3 imports, a seed with concurrency and locking rules, and touches the session table.
- **Verification document:** `docs/ai/M1-verification.md` (Module 2 rows). `docs/ai/` contains only `DOCS-FIRST-WORKFLOW.md` and `M1-verification.md`, so there is no `ECA-NNN` convention in this repo.
- **Contracts that decide behavior:** `SPEC.md` Module 2 (line 121), data model and slug rules (lines 36 to 100), section 7 "Seed contract" (lines 186 to 209), password rules (line 287), `ADR-001`.
- No new dependency. No schema or migration change.

## 2. Scope

In scope: (1) shared password helper; (2) idempotent seed for the demo user, two canonical forms, fixed-id fields and ten canonical sample submissions; (3) seed tests on `formline_test`, including real PostgreSQL concurrency, lock and rollback tests; (4) Module 2 rows of `M1-verification.md`; (5) the tooling wiring in 4.2 (one `npm` script and one `tsconfig.json` include entry).

Out of scope: auth routes, login and register UI, cookies, blocklist and length policy, dummy unknown-email verify, ordinary form creation and slug suffix retry, any HTTP route, Docker or deploy-time seeding (Milestone 4).

## 3. Facts verified from the checkout

| Fact | Source |
| ---- | ------ |
| `argon2.verify` throws `TypeError` on a malformed stored hash (`pchstr must contain a $ as first char`, `pchstr must be a non-empty string`). It does not return `false` | Node one-liner run in `server/`, 2026-12-20 |
| `@prisma/adapter-pg@7.10.1` maps `23505` to `UniqueConstraintViolation` with `constraint: { index: error.constraint }`. It has no case for `23514`: that falls to `default` (`kind: "postgres"`, `code`, `message`, `detail`) and drops the constraint name | `server/node_modules/@prisma/adapter-pg/dist/index.js`, `mapDriverError` |
| Prisma client exposes `isolationLevel: 'ReadCommitted'` | `server/generated/prisma/internal/prismaNamespace.ts` |
| `tsconfig.json` and `tsconfig.build.json` include only `src/**/*.ts` (plus generated client and config files). `eslint.config.js` uses `projectService` | `server/` configs |
| `tsx@4.23.16` is already a pinned devDependency and already runs scripts (`"dev": "tsx watch src/index.ts"`, `"test:reset": "tsx src/testing/reset-test-database.ts"`). So `tsx prisma/seed.ts` adds no dependency. Node type stripping is not needed | `server/package.json` |
| `crypto.randomUUIDv7()` exists on Node 26.15.1 (output `01a29369-c997-7d56-8de7-3f207f558c2e`) and is typed in `@types/node@26.6.12` | Node one-liner and `node_modules/@types/node/crypto.d.ts:3031` |
| Triggers exist **only on `FormSlug`** (`form_slug_immutable` BEFORE UPDATE, `form_slug_no_delete` BEFORE DELETE, `form_slug_no_truncate` BEFORE TRUNCATE). No trigger on `User`, `Session`, `Form`, `FormField` or `Submission` | `server/prisma/migrations/20261219120000_init/migration.sql` lines 134 to 157 |
| Unique indexes exist: `User_email_key`, `Session_tokenHash_key`, `FormSlug_slug_key`, `Form_formSlugId_key`, `FormField_formId_seedKey_key` (line 97), `Submission_formId_seedKey_key` (line 100). No non-unique index exists | migration lines 85 to 100 |
| `formline_test` already holds the two canonical `FormSlug` rows permanently. Tests run serially (`fileParallelism: false`) through `requireTestDatabaseUrl()` | `M1-verification.md` notes, `vitest.config.ts`, `form-slug.test.ts` |
| `git status` is clean and the plan is committed at `b0694f3` (owner commit) | `git log`, `git status` |

Not yet verified (must be proven during implementation): (a) whether Prisma actually issues an explicit isolation statement for `ReadCommitted` when the connection default differs (the test in 4.6 is designed to detect this); (b) the Prisma error shape for a `23505` raised inside `$executeRaw` in an interactive transaction. (b) only matters for diagnostics, because seed never catches and continues.

## 4. Design

### 4.1 Password helper: `server/src/password.ts`

Exports only:

- `hashPassword(plain: string): Promise<string>`: NFC normalize, then `argon2.hash` with `argon2id`, `memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`.
- `verifyPassword(hash: string, plain: string): Promise<boolean>`: NFC normalize, then `argon2.verify`.

The helper is strict: a malformed stored hash throws `TypeError` (decision D4). The seed treats **only** the argon2 malformed-hash failure as "does not verify": it catches `TypeError` whose message starts with `pchstr`, and rethrows everything else. A test pins that message shape, so an `argon2` upgrade that changes it fails a test instead of silently turning a programming error into "not verifying". Neither the password nor the stored hash is ever put in an error message or log line.

`argon2.test.ts` stays as is. `password.test.ts` proves NFC equivalence (composed and decomposed forms), correct and incorrect verify, the encoded-string prefix `$argon2id$v=19$m=19456,t=2,p=1$`, the malformed-hash `TypeError`, and that errors do not contain the input.

### 4.2 Seed layout and tooling (D1, D2)

- Logic: `server/src/seed/` (typechecked, linted, tested, no `any`). Exports `runSeed(prisma: PrismaClient): Promise<SeedResult>`. The client is a parameter, so tests run it against `formline_test` and never read `DATABASE_URL`.
- Entry: **`server/prisma/seed.ts`**, a thin file that reads `DATABASE_URL` through `readEnv`, builds the client with `createPrismaClient`, calls `runSeed`, disconnects, and sets the exit code. This keeps the path `SPEC.md` names (line 123: "Idempotent seed (`server/prisma/seed.ts`)"), so **no SPEC change is needed.**
- Tooling coverage: add `"prisma/seed.ts"` to `include` in `server/tsconfig.json` only. That puts it under `npm run typecheck` and under `eslint` `projectService`. It is not added to `tsconfig.build.json`; compiling and shipping the seed for Milestone 4 deploy is a Milestone 4 decision (the runtime image has no `tsx`, which is a devDependency).
- Command: add `"seed": "tsx prisma/seed.ts"` to `server/package.json` scripts. No `prisma db seed` wiring, because `prisma7.config.ts` has no `seed` key and the owner has not asked for it.
- A smoke test runs the entry's `main` logic through `runSeed` on `formline_test`; the entry file stays trivial.

### 4.3 Seed algorithm

Lock order, written down once: **reserved `FormSlug` rows, then the `User` row, then canonical `Form` rows.** Every writer that takes more than one of these takes them in this order.

Pre-transaction (hashing is never inside the transaction):

1. Read the demo user (by normalized email `demo@formline.app`). Record a snapshot: `exists`, and if it exists, `observedHash`.
2. If it exists, `verifyPassword(observedHash, DEMO_PASSWORD)` (malformed hash counts as not verifying, 4.1). Record `verified`.
3. If it does not exist, or exists and did not verify, compute `replacement = hashPassword(DEMO_PASSWORD)`.

Transaction: `prisma.$transaction(fn, { isolationLevel: ReadCommitted, maxWait: 10_000, timeout: 30_000 })` (D6). Steps in order:

1. Assert `current_setting('transaction_isolation') = 'read committed'`; throw otherwise.
2. `INSERT INTO "FormSlug" (id, slug, reserved) VALUES (...) ON CONFLICT (slug) DO NOTHING` for the two slugs. Not an upsert. Ids come from `crypto.randomUUIDv7()` (same family as Prisma's `uuid(7)` default). Raw insert bypasses the Prisma default, so ids are supplied explicitly. A test asserts the inserted id has version nibble `7` when the row was created by this run.
3. `SELECT id FROM "FormSlug" WHERE slug = $1 FOR UPDATE`, **one statement per slug**, `beta-waitlist` then `product-feedback-survey`. One statement per slug makes the acquisition order explicit.
4. Demo user: `SELECT id, "passwordHash" FROM "User" WHERE email = $1 FOR UPDATE` and compare with the snapshot. Exhaustive cases:

   | Pre-check snapshot | In transaction | Action |
   | ------------------ | -------------- | ------ |
   | absent | absent | create user with `replacement` |
   | present, hash `H`, verified | present, same hash `H` | keep hash and sessions |
   | present, hash `H`, not verified | present, same hash `H` | update hash to `replacement` and `deleteMany` this user's sessions, same transaction |
   | any | existence changed, or hash differs from snapshot | throw `SeedStaleStateError`; roll back; redo from the pre-transaction check |

   `runSeed` allows at most 3 attempts (D5), implemented by a small pure helper `withStaleRetry(maxAttempts, attempt)` that is unit-tested on its own with a fake attempt function. If all attempts are stale, throw. No hashing happens inside the transaction. The user row lock makes the compare-and-update atomic under Read Committed.
5. For each canonical slug, same order: `SELECT id, "userId" FROM "Form" WHERE "formSlugId" = $1 FOR UPDATE`. A missing form has no row to lock; the slug lock already covers it.
6. Integrity checks, all of which fail loudly with a dedicated error and never repair silently (D7):
   - an existing canonical form owned by a user other than the demo user;
   - an existing row whose fixed canonical field id belongs to a different form than expected (a field must never be moved between forms by an upsert);
   - a submission `seedKey` row that belongs to an unexpected form cannot occur given `(formId, seedKey)` uniqueness, so it needs no extra check.
7. Upsert each canonical form: `title`, `description`, `status = PUBLISHED`, `thankYouMessage`; create it on the reserved slug row if missing.
8. Upsert fields by fixed `id` (setting `seedKey`), then upsert the ten sample submissions by `(formId, seedKey)` (`answers`, `fieldsSnapshot`, fixed `submittedAt`). The compound unique `Submission_formId_seedKey_key` exists (migration line 100), so no migration is needed.
9. Nothing is deleted except the demo user's sessions on hash replacement. Extra forms, extra fields, extra submissions and other users are never touched.

Seed never writes `FormSlug` beyond the `DO NOTHING` insert, so the `form_slug_immutable` and delete triggers are not involved. Test reset deletes the demo user (cascade to forms, fields, submissions, sessions); no trigger exists on those tables, and `FormSlug` rows are untouched.

Concurrency edge accepted and documented: if another writer creates `demo@formline.app` between step 3 and the user insert (for example a future register route), the insert hits `User_email_key`, seed fails loudly, and a rerun succeeds. Seed does not catch and continue (SPEC line 191).

Slug retry: Module 2 has no code path that inserts an ordinary `FormSlug`, so no `23505` or `23514` retry exists here. `ON CONFLICT DO NOTHING` never raises `23505`. Evidence from `SPEC.md`: "Milestone 1 inserts the two reserved `FormSlug` rows and the seed forms. Reserved-slug rejection on create is enforced when the first create route lands in Milestone 2." (line 79); "If the requested slug is taken, reserved, or retired, append `-` plus 4 lowercase alphanumeric characters from a CSPRNG" and "Ordinary creates and duplicates cannot use a reserved slug." (lines 67 and 69); "On a `FormSlug.slug` unique conflict, roll back and retry the whole transaction with a new suffix... Do not retry unrelated database errors." (line 63). For that later route: `23505` is attributable by `constraint.index` (`FormSlug_slug_key`), while `23514` is not attributable through the adapter and is not a concurrency conflict, so the suffix rule, not a retry, must prevent it.

### 4.4 Restore scope (SPEC quotes)

The seed overwrites canonical fixture content; it is not limited to ids, `seedKey` and status. Verbatim:

- Line 86: "Canonical seed fields use fixed ids and stable `seedKey` values. Reseed upserts those fields by id."
- Line 93: "Seed restoration may update only the ten canonical sample submissions identified by `seedKey`."
- Line 204: "Reseed restores the two canonical forms, including properties, publication status, and canonical fields upserted by fixed id. Restoration sets those forms back to `PUBLISHED`. It restores the 6 + 4 canonical submissions identified by `seedKey`, including their `fieldsSnapshot`."

So an owner edit to a canonical field label or to a canonical sample submission is reverted by reseed, while line 73 keeps canonical forms editable between reseeds. This is the specified behavior, not a new decision.

### 4.5 Fixtures and answer contract (D3, blocker)

`SPEC.md` fixes titles, slugs, counts (6 and 4), `PUBLISHED`, stable `seedKey` and field ids. It does not fix field lists, copy, rating scale, demo user `name`, `submittedAt`, or the JSON shape of `answers` per field type. **Draft for the owner to approve or replace:**

| Form | Draft fields (type) | Sample submissions |
| ---- | ------------------- | ------------------ |
| Product Feedback Survey | Heading (`HEADING`); Name (`SHORT_TEXT`, optional); Email (`EMAIL`, optional); Overall rating 1 to 5 (`RATING`, required); How often do you use it (`MULTIPLE_CHOICE`); Features you use (`CHECKBOXES`); Role (`DROPDOWN`); What should we improve (`LONG_TEXT`) | 6, varied, some optional fields empty |
| Beta Waitlist | Name (`SHORT_TEXT`, required); Email (`EMAIL`, required); Team size (`NUMBER`); Primary use case (`DROPDOWN`); Anything else (`LONG_TEXT`, optional) | 4 |

Draft answer shapes, keyed by field id: text types, `EMAIL`, `MULTIPLE_CHOICE`, `DROPDOWN` store a string (a member of `options` for choice types); `CHECKBOXES` stores `string[]` (each a member of `options`); `NUMBER` and `RATING` store a JSON number (`RATING` integer 1 to 5); `HEADING` has no answer; an unanswered optional field is omitted. `fieldsSnapshot` is the array of `{ id, type, label, placeholder, required, options, order }` per SPEC line 91. These shapes bind the later public submission route, so approving them in D3 settles one contract. If the owner wants them recorded in `SPEC.md`, that is a separate owner-authorized edit.

Fixture constants (field ids, `seedKey` values, `submittedAt`) are fixed in code. Field ids are fixed UUIDs, not regenerated.

### 4.6 Indexes (D8)

Provisional: **no new index and no migration in Module 2.** Existing indexes are the unique ones listed in section 3 only. `Session` is a shared table, so the demo account's own session count is not the right argument. The argument is that the seed's `DELETE FROM "Session" WHERE "userId" = $1` runs only when the demo hash is replaced (rare, deploy-time) and that adding an index needs a migration outside this slice. Revisit `Session(userId)` when Module 3 adds logout-all or session cleanup, and `Form(userId)` and `Submission(formId)` when list queries exist and can be measured.

### 4.7 Tests (real PostgreSQL, `formline_test` only, no `TRUNCATE`, no mocked transactions, no test-only code in production)

Files: `server/src/password.test.ts`, `server/src/seed/seed.test.ts`, `server/src/seed/stale-retry.test.ts`, a fixture consistency test. Reset rule: the `FormSlug` rows persist; a test returns to a clean demo state by deleting the demo user (cascade) and then seeding.

Test harness (all in test files):

- **Isolation proof:** the test's Prisma client uses `PrismaPg({ connectionString, options: '-c default_transaction_isolation=repeatable read', application_name: 'formline-seed-test' })`. The seed's in-transaction assertion (step 1) can pass only if the seed set Read Committed explicitly, because the connection default differs. If Prisma skips the explicit statement, the assertion fails and the fallback is to issue `SET TRANSACTION ISOLATION LEVEL READ COMMITTED` ourselves as the transaction's first statement.
- **Deterministic waiting:** the side `pg` client holds a lock; the test polls `pg_stat_activity` for `application_name = 'formline-seed-test' AND wait_event_type = 'Lock'`, with a timeout, never a fixed sleep. By then the pre-transaction check is finished.

| Test | Proves (M1-verification row) |
| ---- | ---------------------------- |
| Seed twice: same row counts, same ids, same fixed field ids | Seed, Seed field keys, Demo reserved slugs, Canonical field ids |
| Extra demo form, extra field on a canonical form, extra submission on a canonical form, and a non-demo user's rows: reseed leaves them identical (compare full rows before and after) | Seed |
| Canonical form set to `DRAFT`: reseed makes it `PUBLISHED` | Canonical reseed status |
| Edit a canonical field label and a canonical submission's answers: reseed restores both; ids and `seedKey` unchanged | Seed field keys |
| Hash already verifies: hash unchanged, an existing demo session survives | Demo session revoke (negative case) |
| Valid but different Argon2id hash plus a session: after reseed the password verifies and the session is gone | Demo session revoke |
| Malformed stored hash: replaced, sessions deleted, nothing else propagates | Malformed stored hash |
| Stale state, three cases, using the lock wait above: side client holds the `beta-waitlist` slug `FOR UPDATE`; seed waits; side client (a) changes the demo hash, (b) deletes the demo user, (c) inserts the demo user when it was absent; release; seed finishes correctly after redo | Stale state redo |
| `withStaleRetry`: succeeds on attempt 2; throws after 3 stale attempts (pure unit test with a fake) | Stale state redo (bound) |
| **Concurrent first run:** no demo user, no canonical forms; two `PrismaClient`s call `runSeed` together; both resolve; one demo user; one form per reserved slug | Concurrent first run |
| **Concurrent recreate (the SPEC scenario):** demo user exists, one canonical form row deleted (its slug row stays), the other canonical form intact; two concurrent `runSeed`; both succeed; the intact form is unchanged; the missing form exists exactly once with the same fixed field ids and its sample submissions; neither slug row changed id or `reserved` | Concurrent seed recreate |
| **Lock order, observed in PostgreSQL:** (1) side client holds `product-feedback-survey` `FOR UPDATE`; seed waits on it; `SELECT ... FOR UPDATE NOWAIT` on `beta-waitlist` from the side client fails (seed already holds it). (2) side client holds `beta-waitlist`; seed waits; `NOWAIT` on `product-feedback-survey` succeeds (seed has not taken it) | Seed slug lock |
| Side client holds `FOR SHARE` on an existing canonical `Form` row (as a submission would); seed blocks until release | Seed form row lock |
| User row lock: side client holds the demo `User` row `FOR UPDATE`; seed waits; after release it finishes | Seed user row lock |
| **Rollback after all writes:** state first modified (valid different hash, a demo session, a canonical field relabelled, a canonical submission changed, a canonical form `DRAFT`, an extra form). A test-only trigger on `Submission`, created in `formline_test` by the side client and dropped in `afterAll` (and `DROP TRIGGER IF EXISTS` in `beforeAll`), raises for the last canonical `seedKey`, so the failure comes after the hash update, the session delete, and the other fixture writes. After the failed seed, a full snapshot of demo user, sessions, forms, fields and submissions equals the pre-seed snapshot | Seed rollback atomicity |
| Field id of a canonical field points at the wrong form: seed throws the integrity error and writes nothing | Canonical field ownership |
| Canonical form owned by a non-demo user: seed throws and that user's rows are unchanged | Canonical form ownership |
| Rows created by this run in `FormSlug` have a UUID with version nibble `7` (in a database where the slug rows do not yet exist, or by calling the id generator) | Slug id UUIDv7 |
| Hashes match `^\$argon2id\$v=19\$m=19456,t=2,p=1\$` and verify with `FormlineDemo2026!` | Password hashing, Shared password helper |
| Fixture consistency: each submission's `answers` keys are field ids of its form, values match the type shape in 4.5, `fieldsSnapshot` equals the canonical field list | Seed field keys |
| Seed transaction isolation (harness above) | Seed isolation |

### 4.8 Manual verification (for the owner after implementation)

All from `C:\dev\formline\server`, Node 26.15.1, `docker compose up -d db` from the repo root, `.env` set:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Essential. Then, optional against the dev database (writes demo rows to `formline`, never `formline_test`), run twice to see idempotency:

```powershell
npm run seed
npm run seed
```

Nothing is executed during this planning stage.

## 5. Owner decisions

Genuine owner-level decisions (they set product or contract behavior):

| ID | Decision | Recommendation |
| -- | -------- | -------------- |
| D3 | Fixture content and answer JSON shapes (4.5): fields, copy, descriptions, `thankYouMessage`, rating scale, demo `name`, `submittedAt` policy | Approve the draft or replace it. **Blocker.** |
| D4 | Strict `verifyPassword`; seed alone catches the argon2 malformed-hash `TypeError` | Approve as written |
| D7 | Canonical form owned by a non-demo user, or a fixed field id on the wrong form: fail loudly, never repair | Approve as written |

Engineering choices made in this plan (owner may veto; not architecture-level): D1 (logic in `src/seed/`, thin `prisma/seed.ts`, `tsconfig.json` include), D2 (`npm run seed` only), D5 (3 attempts), D6 (`maxWait` 10 s, `timeout` 30 s: Prisma defaults of 2 s and 5 s are shorter than the wait for in-flight submissions that hold `FOR SHARE`), D8 (no index now), D9 (use `M1-verification.md`).

Pending owner question carried from revision 1: reword the carry-forward bullet "Module 2, slug retry" in `M1-verification.md` to "Milestone 2 create route" (C2). It is **not** edited in this revision.

## 6. Conflicts and gaps (nothing backfilled to justify code)

- **C1 (resolved by plan):** SPEC path `server/prisma/seed.ts` was outside the TS and lint projects. Resolved without a SPEC change by a thin entry at that path plus the `tsconfig.json` include entry.
- **C2 (needs owner OK):** carry-forward wording, see above.
- **C3:** answer shapes and rating scale are undefined in SPEC. Settled by D3.
- **C4:** `M1-verification.md` rows added in revisions 1 and 2 (see section 7).

## 7. Doc delta, reading, plain language

Doc delta in revision 2: this file revised; `M1-verification.md` rows added or reworded (malformed hash, stale state redo, concurrent first run, seed user row lock, seed lock order, seed rollback atomicity, canonical field ownership, slug id UUIDv7) and two carry-forward bullets added (Module 3 malformed hash, `Session(userId)` revisit). No SPEC, ADR or AGENTS change.

Distinction between the two concurrency rows: "Concurrent seed recreate" (pre-existing row) is the SPEC scenario with a surviving demo user and one deleted canonical form. "Concurrent first run" covers a database with no demo user at all, where the user insert is what must serialize.

Reading: PostgreSQL [explicit locking](https://www.postgresql.org/docs/16/explicit-locking.html), [INSERT ... ON CONFLICT](https://www.postgresql.org/docs/16/sql-insert.html#SQL-ON-CONFLICT), [Read Committed](https://www.postgresql.org/docs/16/transaction-iso.html#XACT-READ-COMMITTED), `SELECT ... FOR UPDATE NOWAIT`, Prisma [interactive transactions](https://www.prisma.io/docs/orm/prisma-client/queries/transactions#interactive-transactions), Node [`crypto.randomUUIDv7`](https://nodejs.org/api/crypto.html).

Plain language: the seed makes sure the two reserved slug rows exist, then locks them, then the demo user, then the canonical forms, always in that order, so two seeds started together queue instead of both creating the same thing. Passwords are hashed before the transaction opens because hashing is slow. If anything about the demo user changes between the early check and the locked check, the seed starts over, at most three times. If the demo hash is replaced, the demo user's sessions are deleted in the same transaction. Rejected: upserting the slug rows, catching a unique violation and continuing, hashing inside the transaction, injecting a failure hook into production code for tests.

## 8. Review dispositions (revision 2)

Two external reviews were evaluated against the checkout. Where they disagree, the repo decides.

| Review point | Disposition |
| ------------ | ----------- |
| Lock the demo `User` row (Claude 1) | Accepted, step 4 |
| User absent or present between reads (ChatGPT M1) | Accepted, exhaustive table in step 4. This case was a real gap in revision 1 |
| Prove isolation with a connection default of repeatable read (Claude 2) | Accepted, 4.7. Whether Prisma emits the statement stays unverified until implementation, with a stated fallback |
| Stale-hash test without a hook (Claude 3) | Accepted: lock-wait plus `pg_stat_activity` poll with a timeout |
| How `npm run seed` runs TypeScript (Claude 4) | `tsx@4.23.16` is already pinned and used by two scripts; no new dependency. Evidence in section 3 |
| Triggers may conflict with restore or test reset (Claude 5) | Checked: triggers exist only on `FormSlug`, and seed never updates or deletes it. Evidence in section 3 |
| SPEC does not mandate overwriting labels and submissions (Claude 6) | **Not accepted.** SPEC lines 86, 93 and 204 mandate it. Quoted in 4.4. Not an owner decision |
| `(formId, seedKey)` unique exists (Claude 7) | Confirmed, migration line 100 (and line 97 for fields). No migration needed |
| Narrow `TypeError` catch (Claude 8, ChatGPT M6) | Accepted: catch only the `pchstr` shape, pinned by a test; no hash or password in errors. Module 3 note added to carry-forward |
| D5 to D9 agreement; `Session(userId)` revisit (Claude 9) | Accepted. D8 reasoning corrected to not rely on demo-sized tables (ChatGPT M10) |
| Slug-retry scope (Claude 10) | SPEC lines 63, 67, 69 and 79 quoted in 4.3. The carry-forward reword remains pending the owner |
| Markdown format check, row overlap (Claude 11) | No prettier config exists, only `.editorconfig`. Row overlap explained in section 7 |
| Concurrent recreate must match the SPEC scenario (ChatGPT M2) | Accepted, two separate tests |
| Rollback failure must follow all writes (ChatGPT M3) | Accepted: a real test-only database trigger on the last submission write, no production hook |
| Answer JSON contract (ChatGPT M4) | Accepted as part of D3, 4.5 |
| UUIDv7 for raw slug insert (ChatGPT 5) | Resolved: `crypto.randomUUIDv7()` exists on Node 26.15.1 |
| Lock order proof (ChatGPT 7) | Accepted: `NOWAIT` probes in both directions |
| Fixed field id belongs to wrong form (ChatGPT 8) | Accepted, step 6 and a test |
| Keep SPEC entry, no SPEC change (ChatGPT 9) versus no stub (Claude Q1) | Reviewers conflict. SPEC line 123 names `server/prisma/seed.ts`, so a thin entry there needs no SPEC edit and the stub is covered by a `tsconfig.json` include. ChatGPT's position wins |
