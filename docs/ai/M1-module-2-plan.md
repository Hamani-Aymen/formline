# Milestone 1, Module 2 plan: Demo Data and Seed Lifecycle

Status: **PLAN ONLY (revision 7).** No `src/` code, schema, migration, workflow, `SPEC.md`, or dependency change is authorized by this document. Implementation needs a separate owner approval that names this revision.

Branch: `feat/m1-module-2-seed-lifecycle`. Revision 1 is commit `b0694f3`, revision 2 is `e1df9bf`, revision 3 is `7891eb0`, revision 4 is `fac47b1`, revision 5 is `81eb02b`. Revisions 3 to 6 respond to the second to fifth rounds of two independent reviews (section 8). Revision 6 only adds one test and records dispositions.

**Owner decisions recorded (2026-12-20):** D3 approved (fixture content). D4 approved ("technical, not product"). D7 approved. D10 approved. Q3 approved and applied to `M1-verification.md`. D11 decided: do **not** depend on a manual run; CI runs the fresh-database test (revision 7).

**Gates still open:**
1. ~~`SPEC.md` line 202 amendment~~ Authorized by the owner ("SPEC 202: apply", 2026-12-20) and applied (revision 7). Line 203 unchanged.
2. The implementation approval that names this revision and its commit. The CI step in 4.7 changes `.github/workflows/ci.yml`, so that approval must include the workflow file for this slice.

## 1. Classification and documents

- **Non-trivial.** It adds a cross-cutting helper that Module 3 imports, a seed with concurrency and locking rules, and touches the session table.
- **Verification document:** `docs/ai/M1-verification.md` (Module 2 rows). `docs/ai/` contains only `DOCS-FIRST-WORKFLOW.md` and `M1-verification.md`, so there is no `ECA-NNN` convention in this repo.
- **Contracts that decide behavior:** `SPEC.md` Module 2 (line 121), data model and slug rules (lines 36 to 100), section 7 "Seed contract" (lines 186 to 209), password rules (line 287), `ADR-001`.
- No new dependency. No schema or migration change.

## 2. Scope

In scope: (1) shared password helper; (2) idempotent seed for the demo user, two canonical forms, fixed-id fields and ten canonical sample submissions; (3) seed tests on `formline_test`, including real PostgreSQL concurrency, lock and rollback tests, and one opt-in fresh-database test; (4) Module 2 rows of `M1-verification.md`; (5) tooling wiring in 4.2 (one `npm` script and one `tsconfig.json` include entry); (6) one CI step in `.github/workflows/ci.yml` that runs the fresh-database test (4.7, owner decision D11).

Out of scope: auth routes, login and register UI, cookies, blocklist and length policy, dummy unknown-email verify, ordinary form creation and slug suffix retry, any HTTP route, Docker or deploy-time seeding (Milestone 4).

## 3. Facts verified from the checkout

Raw outputs were captured on 2026-12-20 on Node 26.15.1 and are reproduced in the revision 3 chat summary.

| Fact | Source |
| ---- | ------ |
| `argon2.verify` on stored-hash inputs behaves in **three** ways: returns `true`, returns `false`, or throws, and the thrown type and message vary. See the matrix in 4.1 | Node script run in `server/` |
| `argon2.verify` returns `true` for a valid hash of the right password with **other parameters** (`m=4096`) and with **other variants** (`argon2i`, `argon2d`) | same matrix |
| `argon2@0.45.3` exports `needsRehash`. It returns `true` for the `m=4096` hash. For `argon2i` and `argon2d` hashes created with the **locked** memory, time and parallelism values (the exact inputs tested) it returns `false`, so on those inputs it does not flag the wrong variant. It throws `TypeError` on a malformed hash. It is not used | same script |
| `argon2.hash` with the project options yields a 22-character salt part (16 bytes) and a 43-character digest part (32 bytes), unpadded. 300 fresh hashes all matched the strict pattern in 4.1. **Correction to revision 4:** `saltLength` is **not** a supported option in `argon2@0.45.3`. `argon2.d.cts` lists `hashLength` (line 17) and `salt?: Buffer` (line 23) and no `saltLength`; `argon2.cjs` defaults `hashLength: 32` (line 30) and generates the salt with `randomBytes(16)` when none is given (line 90). Revision 4's experiment that "passing `saltLength: 16` gives the same lengths" proved nothing, because the property is ignored. Found by an independent review and confirmed in the installed package | `server/node_modules/argon2/argon2.d.cts`, `argon2.cjs` |
| `@prisma/adapter-pg@7.10.1` `startTransaction` sends `BEGIN` and then, when an isolation level is passed, `SET TRANSACTION ISOLATION LEVEL <level>` as the next statement, before control returns to the transaction callback | `adapter-pg/dist/index.js` lines 755 to 761 |
| PostgreSQL rejects `SET TRANSACTION ISOLATION LEVEL` after any query, and `set_config(...)` is a query: `BEGIN; set_config; SET TRANSACTION ISOLATION LEVEL` fails with `25001`. The order `BEGIN; SET TRANSACTION ISOLATION LEVEL READ COMMITTED; set_config('lock_timeout', '25000ms', true)` works and shows `read committed` and `25s` | script against `formline_test` |
| `set_config('lock_timeout', $1, true)` accepts a bound parameter. `2147483647ms` is accepted, `2147483648ms` fails with `22023`, `0ms` is accepted and **disables** the timeout, and `1ms; DROP TABLE x` fails with `22023`. The setting does not survive `COMMIT` | same script |
| `npm run test:reset` runs `server/src/testing/reset-test-database.ts`: the test-database guard (`TEST_DATABASE_URL` set, `postgres(ql):` scheme, loopback host, database named exactly `formline_test`), then the installed Prisma CLI `migrate reset --force` with `DATABASE_URL` replaced by that URL. The file's own comment: "Destructive: drops and recreates the schema of the test database only" | `server/src/testing/reset-test-database.ts`, `test-database.ts` |
| `@prisma/adapter-pg@7.10.1` maps SQLSTATE `23505` to `UniqueConstraintViolation` with `constraint: { index: error.constraint }`. It has no case for `23514`: that falls to `default` (`kind: "postgres"`, `code`, `message`, `detail`) and drops the constraint name | `server/node_modules/@prisma/adapter-pg/dist/index.js`, `mapDriverError` |
| A `pg` `options` string splits on whitespace. `-c default_transaction_isolation=repeatable read` fails with `invalid value for parameter "default_transaction_isolation": "repeatable"`. `-c default_transaction_isolation=repeatable\ read` (JS string `'...repeatable\\ read'`) works and `SHOW default_transaction_isolation` returns `repeatable read`; `application_name` is also honored | script against `formline_test`, read-only `SHOW` |
| Prisma client exposes `isolationLevel: 'ReadCommitted'` | `server/generated/prisma/internal/prismaNamespace.ts` |
| `server/tsconfig.json` has **no `rootDir`** (so adding `prisma/seed.ts` to `include` cannot raise TS6059). `tsconfig.build.json` sets `rootDir: "."` and its `include` stays `src/**/*.ts` plus the generated client, unchanged by this plan. `eslint.config.js` uses `projectService` | `server/` configs |
| `readEnv` requires only `DATABASE_URL`. `NODE_ENV`, `PORT`, `CLIENT_ORIGIN`, `TRUST_PROXY_HOPS` have defaults, so `npm run seed` needs no other variable | `server/src/env.ts` |
| `tsx@4.23.16` is already a pinned devDependency and already runs scripts (`dev`, `test:reset`). `tsx prisma/seed.ts` adds no dependency | `server/package.json` |
| `crypto.randomUUIDv7()` exists on Node 26.15.1 and is typed in `@types/node@26.6.12` (`crypto.d.ts:3031`) | Node one-liner |
| Triggers exist **only on `FormSlug`** (`form_slug_immutable` BEFORE UPDATE, `form_slug_no_delete` BEFORE DELETE, `form_slug_no_truncate` BEFORE TRUNCATE) | migration lines 134 to 157 |
| Unique indexes: `User_email_key`, `Session_tokenHash_key`, `FormSlug_slug_key`, `Form_formSlugId_key`, `FormField_formId_seedKey_key` (line 97), `Submission_formId_seedKey_key` (line 100). No non-unique index | migration lines 85 to 100 |
| `SPEC.md` lines 52 and 53 define `seedKey` as "unique per form when present". So canonical identity of a field or submission is the **pair `(formId, seedKey)`**. The same `seedKey` string on two different forms is allowed | `SPEC.md` |
| The live ruleset `29976577` is `active` and includes `required_status_checks` with context `verify`, integration id `15368` (`updated_at` 2026-12-20T12:39:45+01:00) | `gh api repos/Hamani-Aymen/formline/rulesets/29976577` |
| `formline_test` already holds the two canonical `FormSlug` rows permanently. Tests run serially (`fileParallelism: false`) through `requireTestDatabaseUrl()` | `M1-verification.md` notes, `vitest.config.ts`, `form-slug.test.ts` |

Not yet verified (proven at implementation, not assumed): that the Prisma client passes `ReadCommitted` to the adapter as `READ COMMITTED` (the adapter does emit the statement, see above; the test in 4.7 proves the end-to-end result); whether Prisma's interactive-transaction `timeout` cancels a database-side lock wait (hence the `lock_timeout` in 4.3); the Prisma error shape for a `23505` raised inside `$executeRaw`.

## 4. Design

### 4.1 Password helper: `server/src/password.ts`

Exports only:

- `hashPassword(plain: string): Promise<string>`: NFC normalize, then `argon2.hash` with `argon2id`, `memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`, and `hashLength: 32` made explicit (it equals the package default, so the digest length no longer depends on a default). There is no `saltLength` option in the pinned package. The 16-byte salt is guaranteed by the pinned library, which calls `randomBytes(16)` when no `salt` is passed (section 3). The plan does not pass a custom `salt`. The tests asserting a 22-character salt part and a 43-character digest part therefore also guard against a future `argon2` upgrade changing the salt size.
- `verifyPassword(hash: string, plain: string): Promise<boolean>`: NFC normalize, then `argon2.verify`. Strict: it does not swallow errors.
- `isLockedFormatHash(hash: string): boolean`: a pure structural check of the **complete** encoding, with exact lengths and canonical unpadded Base64. It never calls argon2 and never throws. Pattern (no unbounded quantifier, so there is no backtracking risk on a long database value):

  ```
  ^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{21}[AQgw]\$[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]$
  ```

  Reasoning: the salt part is 16 bytes = 128 bits in 22 Base64 characters (132 bits), so the last 4 bits are zero and the last character must be one of `A Q g w`. The digest part is 32 bytes = 256 bits in 43 characters (258 bits), so the last 2 bits are zero and the last character must be one of `A E I M Q U Y c g k o s w 0 4 8`. Padding `=` and URL-safe characters are rejected. The pattern has **no `m` flag**, so `$` matches only at the true end of input and `^` only at the true start; the tests include the valid hash with a trailing `"\n"` and with a leading space, both of which must be rejected. A test checks the pattern against 300 fresh hashes (all matched in the experiment) and the two last-character sets by brute force over all 64 characters.

Observed behavior of `argon2.verify(hash, 'FormlineDemo2026!')` on stored-hash inputs:

| Stored value | Outcome |
| ------------ | ------- |
| valid, locked parameters | `true` |
| valid, `m=4096` | `true` (wrong parameters) |
| valid `argon2i`, valid `argon2d` | `true` (wrong variant) |
| `not-a-hash` | throws `TypeError: pchstr must contain a $ as first char` |
| empty string | throws `TypeError: pchstr must be a non-empty string` |
| `$` | throws `TypeError: id must satisfy /^[a-z0-9-]{1,32}$/` |
| `$argon2id$` and `$argon2id$v=19$` | throw `TypeError: Cannot read properties of undefined (reading 'm')` |
| params present, hash part missing or empty | throws `TypeError: Cannot read properties of undefined (reading 'byteLength')` |
| `v=zz` | throws `TypeError: pchstr contains too many fileds: 5/4` |
| `m=abc` or `m=0,t=0,p=0` | throws plain `Error: Memory cost is too small` |
| `$argon2x$` id, bcrypt-like string | returns `false` |

Second matrix, **locked prefix `m=19456,t=2,p=1` with a wrong-shaped salt or digest part** (loose pattern with `+` quantifiers versus the strict pattern above; raw results from the revision 4 experiment):

| Stored value (locked prefix) | Loose pattern | Strict pattern | `argon2.verify` |
| ---------------------------- | ------------- | -------------- | --------------- |
| fresh hash | match | match | `true` |
| salt 20 characters | match | reject | `false` |
| salt 24 characters | match | reject | `false` |
| salt 1 character | match | reject | **throws** `Error: Salt is too short` |
| digest 38 characters | match | reject | `false` |
| digest 60 characters | match | reject | `false` |
| digest 1 character | match | reject | **throws** `Error: Output pointer is NULL` |
| digest 100 000 characters | match | reject | `false` |
| digest with non-canonical last character | match | reject | `false` |
| salt with non-canonical last character | match | reject | `false` |
| digest with `=` padding | reject | reject | throws `TypeError: params names must satisfy ...` |
| digest with `-` and `_` | reject | reject | throws `TypeError: params must be in the format name=value` |

This confirms the review finding: the loose pattern let two shapes through that make `argon2.verify` throw (1-character salt or digest), which would have crashed the seed and, in Module 3, produced a `500`. The strict pattern rejects both before argon2 is called.

Conclusion: thrown **types and messages are not uniform** (several `TypeError` messages and plain `Error`s). A seed that catches only `TypeError` starting with `pchstr` would crash on realistic corrupt rows, and one that catches everything could hide programming errors. So the seed **does not rely on catching**. The contract is:

- Invalid stored encoding (`isLockedFormatHash` false: malformed, wrong variant, wrong version, wrong parameters, wrong lengths, non-canonical Base64): non-conforming. `verifyPassword` is **not called**.
- Locked-format, correct password: `verifyPassword` returns `true`; keep the hash.
- Locked-format, wrong password (including a random exact-length canonical value that is not a real hash): `verifyPassword` returns `false`; replace.
- Anything thrown by `verifyPassword` on a locked-format value is unexpected (for example a runtime failure) and **propagates**, failing the seed loudly. The test suite includes exact-length canonical random strings to show `verify` returns `false` for them; that is evidence for the sampled inputs, not a proof for every possible string. Failure mode, stated explicitly: if `verifyPassword` ever throws on a locked-format value, the seed fails loudly, and a login using the same helper would return a `500` unless Module 3 wraps it (Module 3 carry-forward, `M1-verification.md`). The error messages in the matrices (`Salt is too short`, `Output pointer is NULL`, `pchstr ...`) come from the native binding and the package and may change on an `argon2` upgrade. **No test pins any of those messages.** Tests assert only outcomes: `isLockedFormatHash` returns `false`, the seed does not crash, and the hash is replaced.

This settles hash-policy compliance (4.3, D10) without `needsRehash`. Neither the password nor the stored hash is ever put in an error message or log line.

Tests in `password.test.ts`: NFC equivalence (composed and decomposed), correct and incorrect verify, encoded-string prefix, `isLockedFormatHash` accepts 300 fresh hashes, and rejects each row of both matrices (valid-but-wrong-parameter and wrong-variant hashes are generated in the test with `argon2` itself; malformed literals are hard-coded), the last-character sets are checked by brute force over all 64 Base64 characters, 50 random exact-length canonical strings are locked-format and `verifyPassword` returns `false` for each, and error messages never contain the input.

Module 3 reuses `verifyPassword` for login (NFC normalization included). `isLockedFormatHash` enforces the **current seed policy** for the demo account; it is not automatically the acceptance rule for every real account, because a future parameter change would otherwise lock out users whose valid hashes use older parameters. Malformed-hash exceptions at login must become the generic `401`, never a `500`. How to treat valid legacy hashes (accept, rehash on success, or reject) is an explicit Module 3 decision, not settled here.

### 4.2 Seed layout and tooling (D1, D2)

- Logic: `server/src/seed/` (typechecked, linted, tested, no `any`). Exports `runSeed(prisma: PrismaClient, options?: { lockTimeoutMs?: number }): Promise<SeedResult>`. The client is a parameter, so tests run it against `formline_test` and never read `DATABASE_URL`. `lockTimeoutMs` is validated at runtime before any transaction starts: it must be an integer from `1` to `2_147_483_647` (PostgreSQL's maximum in milliseconds; `0` is rejected because it **disables** the timeout, and non-integers are rejected). Default `25_000`.
- Entry: **`server/prisma/seed.ts`**, a thin file that reads `DATABASE_URL` through `readEnv`, builds the client with `createPrismaClient`, calls `runSeed`, disconnects, and sets the exit code. This keeps the path `SPEC.md` names (line 123), so **no SPEC change is needed.**
- Tooling coverage: add `"prisma/seed.ts"` to `include` in `server/tsconfig.json` only. `tsconfig.build.json` is not touched; compiling and shipping the seed for Milestone 4 is a Milestone 4 decision (the runtime image has no `tsx`). The first implementation run must show `typecheck`, `lint` and `build` still pass.
- Command: add `"seed": "tsx prisma/seed.ts"` to `server/package.json` scripts. No `prisma db seed` wiring: `prisma7.config.ts` has no `seed` key and none was requested.
- A smoke test runs the same code path as the entry (`runSeed`) on `formline_test`; the entry file stays trivial.

### 4.3 Seed algorithm

Lock order, stated once: **reserved `FormSlug` rows (`beta-waitlist`, then `product-feedback-survey`), then the demo `User` row, then canonical `Form` rows in slug order.** Write order for fixtures is also fixed: canonical forms in slug order, and within a form fields by `order` then submissions by ascending `seedKey`. So the final fixture write is the last `seedKey` of the `product-feedback-survey` form.

Pre-transaction (hashing never happens inside the transaction):

1. Read the demo user (normalized email `demo@formline.app`). Snapshot: `exists`, and if so `observedHash`.
2. If it exists: if `isLockedFormatHash(observedHash)`, `verified = await verifyPassword(observedHash, DEMO_PASSWORD)`; otherwise `verified = false` (no argon2 call). Define `conforming = isLockedFormatHash(observedHash) && verified`. Any exception from `verifyPassword` on a locked-format value propagates (4.1).
3. If the user does not exist or `conforming` is false, compute `replacement = await hashPassword(DEMO_PASSWORD)`.

Transaction: `prisma.$transaction(fn, { isolationLevel: ReadCommitted, maxWait: 10_000, timeout: 30_000 })` (D6). Statements in order:

Before the callback runs, the adapter has already sent `BEGIN` and `SET TRANSACTION ISOLATION LEVEL READ COMMITTED` (section 3). That order is mandatory: a `set_config` before it fails with `25001`. So the first statement of the callback is:

0. `SELECT set_config('lock_timeout', $1, true)` with the bound value `'<lockTimeoutMs>ms'` (default 25 000 ms; the value was validated as an integer from 1 to 2 147 483 647, and it is a bound parameter, never interpolated into SQL). `is_local = true` scopes it to this transaction. A stuck seed then fails on the database side with `55P03` and rolls back. PostgreSQL's `lock_timeout` applies **per lock acquisition**, not to the whole transaction, so Prisma's `timeout: 30_000` remains the separate overall bound, and Prisma's `timeout` is not assumed to cancel a lock wait.
1. Assert both settings took effect inside the transaction, and throw otherwise: `current_setting('transaction_isolation') = 'read committed'`, and `(SELECT setting::bigint FROM pg_settings WHERE name = 'lock_timeout') = <lockTimeoutMs>` (`pg_settings` reports milliseconds for this setting; that unit is from PostgreSQL documentation and memory, not observed in this repo yet. The first implementation run must paste the observed value, and the assertion is exact equality only. Until then the claim is unverified.)
2. Insert the reserved slugs with **two statements in the same order as the locks**: `INSERT INTO "FormSlug" (id, slug, reserved) VALUES ($1, 'beta-waitlist', true) ON CONFLICT (slug) DO NOTHING`, then the same for `product-feedback-survey`. Not an upsert. Ids come from `crypto.randomUUIDv7()`. A fixed order prevents two concurrent first runs from deadlocking on opposite insert orders.
3. `SELECT id FROM "FormSlug" WHERE slug = $1 FOR UPDATE`, one statement per slug, same order.
4. Demo user: `SELECT id, "passwordHash" FROM "User" WHERE email = $1 FOR UPDATE` and compare with the snapshot:

   | Pre-check snapshot | In transaction | Action |
   | ------------------ | -------------- | ------ |
   | absent | absent | create the user (`name` from the fixture) with `replacement` |
   | present, hash `H`, `conforming` | present, same hash `H` | keep hash and sessions |
   | present, hash `H`, not `conforming` (malformed, wrong variant, wrong parameters, wrong password) | present, same hash `H` | update hash to `replacement` and `deleteMany` this user's sessions, same transaction |
   | any | existence changed, or hash differs from `H` | throw `SeedStaleStateError`, roll back, redo from the pre-transaction check |

   `runSeed` allows at most 3 attempts (D5) through a pure `withStaleRetry(maxAttempts, attempt)` helper, unit-tested alone with a fake attempt. If all attempts are stale, throw. The user row lock makes compare-and-update atomic under Read Committed.
5. For each canonical slug in order: `SELECT id, "userId" FROM "Form" WHERE "formSlugId" = $1 FOR UPDATE`. A missing form has no row to lock; the slug lock already covers it.
6. Integrity checks, each failing loudly with a dedicated error and never repairing silently (D7):
   - an existing canonical form owned by a user other than the demo user;
   - an existing row with a fixed canonical field id that belongs to a different form than expected;
   - an existing field or submission under the canonical form whose `seedKey` equals a canonical key but whose id differs from the fixed id (fields only; submissions have no fixed id).
   Canonical identity of a field or submission is the pair `(formId, seedKey)`; a `seedKey` string equal on an unrelated form is allowed by the schema and by `SPEC.md` lines 52 and 53 ("unique per form when present").
7. Upsert each canonical form: `title`, `description`, `status = PUBLISHED`, `thankYouMessage`; create it on the reserved slug row if missing.
8. Upsert fields by fixed `id` (setting `seedKey`), then upsert the ten sample submissions by `(formId, seedKey)` (`answers`, `fieldsSnapshot`, fixed `submittedAt`). The compound unique `Submission_formId_seedKey_key` exists (migration line 100), so no migration is needed.
9. Nothing is deleted except the demo user's sessions on hash replacement. Extra forms, fields, submissions and other users are never touched.

Seed never writes `FormSlug` beyond the `DO NOTHING` insert, so the `form_slug_*` triggers are not involved. Test reset deletes the demo user (cascade to forms, fields, submissions, sessions); no trigger exists on those tables, and `FormSlug` rows are untouched.

Accepted edge: if another writer creates `demo@formline.app` between step 3 and the user insert (for example a future register route), the insert hits `User_email_key`, seed fails loudly, and a rerun succeeds. Seed does not catch and continue (`SPEC.md` line 191).

Slug retry: Module 2 has no code path that inserts an ordinary `FormSlug`, so there is no `23505` or `23514` retry here. `ON CONFLICT DO NOTHING` never raises `23505`. `SPEC.md` evidence: "Milestone 1 inserts the two reserved `FormSlug` rows and the seed forms. Reserved-slug rejection on create is enforced when the first create route lands in Milestone 2." (line 79, confirmed verbatim); "On a `FormSlug.slug` unique conflict, roll back and retry the whole transaction with a new suffix... Do not retry unrelated database errors." (line 63); "If the requested slug is taken, reserved, or retired, append `-` plus 4 lowercase alphanumeric characters from a CSPRNG..." (line 67); "Ordinary creates and duplicates cannot use a reserved slug." (line 69). For that later route: `23505` is attributable by `constraint.index` (`FormSlug_slug_key`); `23514` is not attributable through the adapter and is not a concurrency conflict, so the suffix rule must prevent it.

### 4.4 Restore scope (SPEC quotes, verified verbatim)

The seed overwrites canonical fixture content, not only ids, `seedKey` and status:

- Line 86: "Canonical seed fields use fixed ids and stable `seedKey` values. Reseed upserts those fields by id."
- Line 93: "Seed restoration may update only the ten canonical sample submissions identified by `seedKey`."
- Line 204: "Reseed restores the two canonical forms, including properties, publication status, and canonical fields upserted by fixed id. Restoration sets those forms back to `PUBLISHED`. It restores the 6 + 4 canonical submissions identified by `seedKey`, including their `fieldsSnapshot`."

So an edit to a canonical field label or a canonical sample submission is reverted by reseed, while line 73 keeps canonical forms editable between reseeds.

### 4.5 Fixtures and answer contract (D3, **approved by the owner 2026-12-20**)

`SPEC.md` fixes only titles, slugs, counts (6 and 4), `PUBLISHED`, stable `seedKey` and field ids. Everything below beyond that was proposed by the plan and approved as D3.

Global rules: fictional people only; every email uses `example.com`; field ids are fixed constants (UUIDv7-shaped literals, pattern `019b3c00-0000-7000-8000-0000000000NN`, `NN` = `01` to `08` for Product Feedback Survey and `11` to `15` for Beta Waitlist); `submittedAt` values are fixed past UTC timestamps; unanswered optional fields are omitted from `answers`; `HEADING` has no answer; demo user `name` = `Demo User`.

Answer shapes (keyed by field id): `SHORT_TEXT`, `LONG_TEXT`, `EMAIL`, `MULTIPLE_CHOICE`, `DROPDOWN` store a string (choice types a member of `options`); `CHECKBOXES` stores `string[]` (each a member of `options`); `NUMBER` stores a JSON number (integer here); `RATING` stores an integer 1 to 5. `fieldsSnapshot` is the array of `{ id, type, label, placeholder, required, options, order }` per `SPEC.md` line 91, built from the canonical fields.

**Form 1: Product Feedback Survey** (slug `product-feedback-survey`)
Description: "Tell us how Formline is working for you. It takes about two minutes." Thank-you: "Thank you for your feedback. It helps us decide what to build next."

| order | seedKey | type | label | required | placeholder | options |
| ----- | ------- | ---- | ----- | -------- | ----------- | ------- |
| 0 | `pf-heading` | `HEADING` | Your experience | no | none | none |
| 1 | `pf-name` | `SHORT_TEXT` | Your name | no | Jane Doe | none |
| 2 | `pf-email` | `EMAIL` | Email | no | you@example.com | none |
| 3 | `pf-rating` | `RATING` | How satisfied are you overall? | yes | none | none |
| 4 | `pf-frequency` | `MULTIPLE_CHOICE` | How often do you use Formline? | yes | none | Daily, Weekly, Monthly, Rarely |
| 5 | `pf-features` | `CHECKBOXES` | Which features do you use? | no | none | Form builder, Shareable links, Responses table, CSV export |
| 6 | `pf-role` | `DROPDOWN` | What best describes your role? | no | none | Founder, Designer, Developer, Marketer, Other |
| 7 | `pf-improve` | `LONG_TEXT` | What should we improve? | no | Share anything on your mind | none |

Sample submissions (`seedKey` `pf-sub-1` to `pf-sub-6`; `-` means omitted):

| key | submittedAt (UTC) | name | email | rating | frequency | features | role | improve |
| --- | ----------------- | ---- | ----- | ------ | --------- | -------- | ---- | ------- |
| pf-sub-1 | 2026-11-03T09:12:00Z | Amira Haddad | amira.haddad@example.com | 5 | Daily | Form builder, Shareable links, CSV export | Founder | Conditional logic would make this perfect. |
| pf-sub-2 | 2026-11-05T14:40:00Z | Lukas Weber | - | 4 | Weekly | Form builder, Responses table | Developer | More export formats. |
| pf-sub-3 | 2026-11-09T11:05:00Z | - | - | 3 | Monthly | Shareable links | Marketer | - |
| pf-sub-4 | 2026-11-12T16:22:00Z | Priya Nair | priya.nair@example.com | 5 | Weekly | Form builder, Shareable links, Responses table, CSV export | Designer | Custom themes, please. |
| pf-sub-5 | 2026-11-18T08:51:00Z | - | - | 2 | Rarely | - | Other | Setup took longer than expected. |
| pf-sub-6 | 2026-11-24T19:30:00Z | Tomas Silva | - | 4 | Daily | Form builder, CSV export | Developer | - |

**Form 2: Beta Waitlist** (slug `beta-waitlist`)
Description: "Join the waitlist for early access to new Formline features." Thank-you: "You are on the list. We will email you when your spot opens."

| order | seedKey | type | label | required | placeholder | options |
| ----- | ------- | ---- | ----- | -------- | ----------- | ------- |
| 0 | `bw-name` | `SHORT_TEXT` | Full name | yes | Jane Doe | none |
| 1 | `bw-email` | `EMAIL` | Work email | yes | you@example.com | none |
| 2 | `bw-team-size` | `NUMBER` | Team size | no | 5 | none |
| 3 | `bw-use-case` | `DROPDOWN` | Primary use case | yes | none | Customer feedback, Event registration, Lead capture, Internal requests, Other |
| 4 | `bw-notes` | `LONG_TEXT` | Anything else we should know? | no | none | none |

Sample submissions (`seedKey` `bw-sub-1` to `bw-sub-4`):

| key | submittedAt (UTC) | name | email | team size | use case | notes |
| --- | ----------------- | ---- | ----- | --------- | -------- | ----- |
| bw-sub-1 | 2026-12-01T10:15:00Z | Chloe Martin | chloe.martin@example.com | 12 | Customer feedback | Interested in webhooks. |
| bw-sub-2 | 2026-12-04T13:02:00Z | Daniel Okafor | daniel.okafor@example.com | 3 | Lead capture | - |
| bw-sub-3 | 2026-12-09T09:47:00Z | Sofia Rossi | sofia.rossi@example.com | 40 | Event registration | We run workshops monthly. |
| bw-sub-4 | 2026-12-14T17:25:00Z | Kenji Tanaka | kenji.tanaka@example.com | - | Internal requests | - |

Every required field is answered in every submission. A fixture consistency test (4.7) enforces: answer keys are field ids of the same form; every choice or checkbox answer is a member of that field's `options` list; `RATING` is an integer 1 to 5; every required field is answered; `fieldsSnapshot` equals the canonical field list.

### 4.6 Indexes (D8)

Provisional: **no new index and no migration in Module 2.** Existing indexes are the unique ones in section 3 only. `Session` is a shared table, so the demo account's own session count is not the argument. The argument is that the seed's `DELETE FROM "Session" WHERE "userId" = $1` runs only when the demo hash is replaced (rare, deploy-time) and that an index needs a migration outside this slice. Revisit `Session(userId)` when Module 3 adds logout-all or session cleanup, and `Form(userId)` and `Submission(formId)` when list queries exist and can be measured.

### 4.7 Tests (real PostgreSQL, `formline_test` only, no `TRUNCATE`, no mocked transactions, no test-only code in production)

Files: `server/src/password.test.ts`, `server/src/seed/seed.test.ts`, `server/src/seed/stale-retry.test.ts`, a fixture consistency test, and the opt-in `server/src/seed/seed-fresh-db.test.ts`. Reset rule: `FormSlug` rows persist; a test returns to a clean demo state by deleting the demo user (cascade) and then seeding.

Harness (all in test files):

- **Isolation proof.** The test Prisma client is `PrismaPg({ connectionString, options: '-c default_transaction_isolation=repeatable\\ read', application_name: 'formline-seed-test' })`. A negative control first runs `SHOW default_transaction_isolation` on that client and asserts `repeatable read`, so the harness is proven before it is trusted. The seed's step 1 assertion then passes only if the seed itself chose Read Committed. **There is no test-side fallback.** If the assertion fails, that is a finding to investigate. Any production workaround belongs in the seed transaction itself (it would have to precede every query, see section 3) and this same test then exercises it. The seed's step 1 also asserts `lock_timeout`, so one passing run shows both settings took effect inside the transaction.
- **Deterministic waiting.** A side `pg` client holds a lock. The test polls `pg_stat_activity` for `application_name = 'formline-seed-test' AND wait_event_type = 'Lock'`, with a timeout, never a fixed sleep. By then the pre-transaction check is finished.

| Test | Proves (M1-verification row) |
| ---- | ---------------------------- |
| Seed twice: same row counts, ids and fixed field ids | Seed, Seed field keys, Demo reserved slugs, Canonical field ids |
| Extra demo form, extra field and extra submission on a canonical form, and a non-demo user's rows: reseed leaves them identical (full-row comparison) | Seed |
| Canonical form `DRAFT`: reseed makes it `PUBLISHED` | Canonical reseed status |
| Edit a canonical field label and a canonical submission: reseed restores both; ids and `seedKey` unchanged | Seed field keys |
| Stored hash is correct, locked-format: hash unchanged, an existing demo session survives | Demo session revoke (negative case) |
| Stored hash is a different valid locked-format hash (wrong password): replaced, password verifies, session gone | Demo session revoke |
| **Correct demo password, wrong parameters (`m=4096`), then wrong variant (`argon2i`):** each is replaced by a locked-format hash, sessions deleted | Nonconforming valid hash |
| Malformed stored hashes, one per row of both matrices in 4.1, including values that make `argon2.verify` throw `TypeError` and plain `Error` (`m=abc`, 1-character salt, 1-character digest) and values it returns `false` for (wrong-length parts): none crash the seed, all are replaced, sessions deleted. A locked-format random value (exact lengths, canonical Base64, not a real hash) is replaced through `verifyPassword` returning `false` | Malformed stored hash |
| Stale state, three cases through the lock wait: side client holds the `beta-waitlist` slug `FOR UPDATE`; seed waits; side client (a) changes the demo hash, (b) deletes the demo user, (c) inserts the demo user when it was absent; release; seed redoes and finishes correctly | Stale state redo |
| `withStaleRetry`: succeeds on attempt 2; throws after 3 stale attempts (pure unit test with a fake) | Stale state redo (bound) |
| **Concurrent first run:** no demo user and no canonical forms; two `PrismaClient`s call `runSeed` together; both resolve; one demo user; one form per reserved slug | Concurrent first run |
| **Concurrent recreate (the SPEC scenario):** demo user exists, one canonical form deleted (slug row stays), the other intact; two concurrent `runSeed`; both succeed; intact form unchanged; missing form exists exactly once with the same fixed field ids and its sample submissions; neither slug row changed id or `reserved` | Concurrent seed recreate |
| **Lock order, observed in PostgreSQL:** (1) side client holds `product-feedback-survey` `FOR UPDATE`; seed waits; `SELECT ... FOR UPDATE NOWAIT` on `beta-waitlist` from the side client fails (seed already holds it). (2) side client holds `beta-waitlist`; seed waits; `NOWAIT` on `product-feedback-survey` succeeds (seed has not taken it) | Seed slug lock, Seed lock order |
| Side client holds `FOR SHARE` on an existing canonical `Form` row (as a submission would); seed blocks until release | Seed form row lock |
| Side client holds the demo `User` row `FOR UPDATE`; seed waits; after release it finishes | Seed user row lock |
| **Lock timeout:** side client holds a slug lock past `lockTimeoutMs`; seed fails with `55P03` and the database is unchanged. **Only this test passes a short value (500 ms).** Every other lock-wait test uses the default 25 000 ms, so slow CI machines cannot trip them. A separate unit test shows `runSeed` rejects `0`, negative numbers, non-integers, `NaN`, and values above `2_147_483_647` before opening a transaction | Seed lock timeout |
| **Rollback after all writes.** Pre-state is modified: valid wrong-password hash, a demo session, a canonical field relabelled, a canonical submission changed, a canonical form `DRAFT`, an extra form. The side client creates a test-only function and trigger, both with names unique to the test (for example `formline_test_inject_failure`), `BEFORE INSERT OR UPDATE ON "Submission" FOR EACH ROW WHEN (NEW."seedKey" = 'pf-sub-6')`, raising an exception whose message includes a fixed marker and `NEW."seedKey"`. Setup (as implemented, see the post-implementation notes in section 8): `DROP ... IF EXISTS` first in `beforeAll`, `CREATE` inside each test (the baseline seed of every test also writes `pf-sub-6`, so the trigger cannot exist before it), `DROP` in `afterEach` and `afterAll`. `CREATE TRIGGER` takes a strong lock on `Submission`, so this file never runs concurrently with others (already serial). The test asserts all three: (1) the seed rejects with that exact database error; (2) the error text names `pf-sub-6`, which by the fixed write order of 4.3 is the final fixture write; (3) a full snapshot of demo user, sessions, forms, fields and submissions equals the pre-seed snapshot. Two variants run, so the claim is tied to a real statement each time: the `pf-sub-6` row **exists** in the pre-state (the seed's upsert issues an `UPDATE`), and the `pf-sub-6` row was deleted beforehand (the upsert issues an `INSERT`) | Seed rollback atomicity |
| A fixed canonical field id sits on the wrong form: seed throws the integrity error and writes nothing | Canonical ownership integrity |
| **Canonical `seedKey` with an unexpected id:** a field on the correct canonical form carries a canonical `seedKey` (for example `pf-rating`) but not the fixed canonical id. Seed throws the dedicated integrity error before any restoration write, and a full snapshot of demo user, sessions, forms, fields and submissions equals the pre-seed snapshot. This is a different corruption from the wrong-form case, and it must be the dedicated error, not the raw `FormField_formId_seedKey_key` unique violation | Canonical ownership integrity |
| Canonical form owned by a non-demo user: seed throws and that user's rows are unchanged | Canonical ownership integrity |
| `randomUUIDv7` output used by seed has version nibble `7` and variant `8` to `b` (generator unit test) | Slug id UUIDv7 (generator) |
| Hashes match `^\$argon2id\$v=19\$m=19456,t=2,p=1\$` and verify with `FormlineDemo2026!` | Password hashing, Shared password helper |
| Fixture consistency (rules at the end of 4.5) | Seed field keys |
| Seed transaction isolation harness above | Seed isolation |

**Fresh-database test (`seed-fresh-db.test.ts`, opt-in).** The permanent rows in `formline_test` mean a missing-slug scenario cannot be made by deleting anything. The test therefore only runs when `FORMLINE_FRESH_DB_TEST=1` is set in the environment (declared with `describe.skipIf`, so without the flag Vitest reports it as **skipped**, never as passed, and the executed-test counts in `M1-verification.md` are not inflated). When it runs, it first asserts **both** preconditions and otherwise fails with "run `npm run test:reset` first": the `FormSlug` table has zero rows, and no `User` with email `demo@formline.app` exists. It never deletes or truncates anything. It proves: two concurrent first-ever seeds both succeed (insert order is fixed, so no deadlock); both `FormSlug` rows exist with `reserved = true`; the stored ids satisfy **both** `substr(id::text, 15, 1) = '7'` (UUID version) **and** `substr(id::text, 20, 1) IN ('8','9','a','b')` (RFC 4122 variant); a further seed reuses the same ids and `reserved` values; repeated seeding never changes them. The default `npm test` skips it.

**CI runs it automatically (D11, owner decision 2026-12-20: do not depend on a manual run).** The CI job (`verify` in `.github/workflows/ci.yml`) creates a fresh disposable `formline_test` service container per run and applies migrations (`Apply migrations` step), so both preconditions hold there without any reset. The plan adds one step immediately before `Test server`, in the same job so the required `verify` check name does not change:

- Name: `Seed test on a fresh database`. Working directory `server`. Environment `FORMLINE_FRESH_DB_TEST: "1"`; `TEST_DATABASE_URL` is already set at job level.
- Command: `npx vitest run src/seed/seed-fresh-db.test.ts` with the JSON reporter writing a report file, followed by a short check in the same step that fails the step unless the report shows at least one passed test and **zero skipped or pending tests**. Without that check, a mistyped or dropped environment variable would make Vitest report the file as skipped and exit `0`, and CI would look green without proving anything. Exact scripting is decided at implementation.
- The existing `Test server` step then runs `npm test` on the now-seeded database. That also proves, on every CI run, that the default suite passes after a first-ever seed (the "`npm test` after the fresh-database run" requirement).
- No dependency, no new secret, no change to job permissions. This is the only workflow change in Module 2. No other CI step changes.

Local reproduction stays available and optional (4.8). The acceptance evidence for the "Fresh database slug creation" row is the green CI run (run id recorded in `M1-verification.md`), not a hand-run.

### 4.8 Manual verification (for the owner after implementation)

All from `C:\dev\formline\server`, Node 26.15.1, `docker compose up -d db` from the repo root, `.env` set:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Essential. Then, optional, a local reproduction of the fresh-database proof that CI runs automatically (the acceptance evidence is the CI run, section 4.7):

```powershell
npm run test:reset
$env:FORMLINE_FRESH_DB_TEST = "1"; npx vitest run src/seed/seed-fresh-db.test.ts; Remove-Item Env:FORMLINE_FRESH_DB_TEST
npm test
```

The last `npm test` is part of the proof: after the fresh-database run `formline_test` holds the seeded demo user, forms and the two slug rows, and the default suite (including the Module 1 `form-slug.test.ts` and every seed test, which must tolerate pre-existing demo data) has to pass on that state.

What `npm run test:reset` touches (read from `server/src/testing/reset-test-database.ts` and `test-database.ts`): it refuses to run unless `TEST_DATABASE_URL` is a `postgres(ql):` URL on a loopback host naming a database called exactly `formline_test`. It then runs the installed Prisma CLI `migrate reset --force` with `DATABASE_URL` overridden to that URL, so the development database `formline` is not the target. The effect is destructive for `formline_test`: the schema is dropped and recreated and every migration is reapplied, which removes **all rows, including the permanent `FormSlug` rows** (a schema drop does not fire the row triggers). That is exactly what the fresh-database test needs and why no row is ever deleted by hand. Caveat: `prisma7.config.ts` has no `seed` key today, so the reset does not seed. If a later change wires `prisma db seed` or `migrations.seed`, the reset would seed as well and the test's empty-table precondition would fail; keep that wiring out unless this test is adapted (the seed-on-reset behavior is Prisma's documented behavior and was not run here).

Then optional, against the dev database (writes demo rows to `formline`, never `formline_test`), run twice to see idempotency:

```powershell
npm run seed
npm run seed
```

Nothing is executed during this planning stage.

## 5. Owner decisions

Status: all rows below were decided by the owner on 2026-12-20.

| ID | Decision | Status |
| -- | -------- | ------ |
| D3 | Fixture content and answer shapes (4.5) | **Approved** |
| D4 | Helper design: strict `verifyPassword` plus pure `isLockedFormatHash`; the seed never catches argon2 errors (4.1). Replaces revision 2's narrow `TypeError` catch, which the matrix showed was unsafe | **Approved** (as a technical decision) |
| D7 | Canonical form owned by a non-demo user, or a fixed field id on the wrong form: fail loudly, never repair | **Approved** |
| D10 | A stored demo hash that verifies the password but is not Argon2id with the locked parameters is **replaced**, with sessions deleted. `SPEC.md` line 202 formerly read "If the stored hash already verifies, leave the hash unchanged." | **Approved**; the `SPEC.md` line 202 amendment below was authorized and applied |
| D11 | CI step that runs the fresh-database test on the empty CI database (workflow change) | **Decided by the owner: yes, automate it in CI** (no reliance on a manual run). See 4.7 |
| Q3 | Carry-forward bullet "Module 2, slug retry" in `M1-verification.md`, reworded to: "Milestone 2, ordinary form-create route: reserved-slug rejection and suffix retry on the `FormSlug.slug` unique conflict only. A reserved-slug `CHECK` violation (`23514`) is not a concurrency retry." | **Approved and applied** to `M1-verification.md` |

**`SPEC.md` line 202 amendment for D10 (authorized by the owner on 2026-12-20 and applied in revision 7; text below is what was applied).**

Text before the amendment:

> Reseed restores the demo account so the canonical password `FormlineDemo2026!` verifies. If the stored hash already verifies, leave the hash unchanged.

Applied replacement of the second sentence:

> If the stored hash verifies the demo password and is an Argon2id encoding with version 19 and the locked parameters (`m=19456,t=2,p=1`), leave it unchanged. Otherwise replace it with a hash in the locked format.

Line 203 (verified: "If reseed replaces the demo password hash, delete existing demo sessions in the same seed transaction as the hash update...") already requires deleting sessions whenever the hash is replaced, so the amendment deliberately does not repeat that and line 203 needs no change. The precise format check (exact lengths, canonical Base64) stays in `docs/ai/M1-module-2-plan.md` section 4.1, not in `SPEC.md`.

Engineering choices made in this plan (owner may veto): D1 (logic in `src/seed/`, thin `prisma/seed.ts`, `tsconfig.json` include), D2 (`npm run seed` only), D5 (3 attempts), D6 (`maxWait` 10 s, `timeout` 30 s, `lock_timeout` 25 s; Prisma defaults of 2 s and 5 s are shorter than a wait for in-flight submissions that hold `FOR SHARE`), D8 (no index now), D9 (use `M1-verification.md`).

## 6. Conflicts and gaps (nothing backfilled to justify code)

- **C1 (resolved):** SPEC path `server/prisma/seed.ts` was outside the TS and lint projects. Resolved by a thin entry plus the `tsconfig.json` include, no SPEC change.
- **C2 (Q3, resolved):** carry-forward wording approved and applied to `M1-verification.md`.
- **C3 (D3, resolved):** answer shapes and rating scale were undefined in SPEC. Defined in 4.5 and approved by the owner.
- **C5 (D10, resolved):** `SPEC.md` line 202 versus the locked hash parameters. Owner approved D10 and authorized the `SPEC.md` edit, applied in revision 7 (text in section 5). Layout (D1) needs no SPEC change; D10 does, so "no SPEC change" applies only to D1.
- **C6:** `M1-verification.md` said the live ruleset requires `verify` only after the owner applies the JSON. The live ruleset now includes `verify` (section 3). The carry-forward bullet is corrected in the same doc change.

## 7. Doc delta, reading, plain language

Doc delta in revision 4: this file revised (strict hash pattern, second matrix, lock-timeout validation and ordering, fresh-database preconditions and skip behavior, `test:reset` effects, D10 SPEC amendment recorded); `M1-verification.md` rows reworded (Malformed stored hash, Seed lock timeout, Seed rollback atomicity, Fresh database slug creation, Password hashing). Revision 3 had added the Nonconforming valid hash, Seed lock timeout, Fresh database slug creation rows, the Module 3 malformed-hash bullet and the ruleset correction. No SPEC, ADR or AGENTS change.

Distinction between the concurrency rows: "Concurrent seed recreate" (pre-existing) is the SPEC scenario with a surviving demo user and one deleted canonical form. "Concurrent first run" has no demo user, so the user insert must serialize. "Fresh database slug creation" is the only one that starts with no reserved slug rows.

Reading: PostgreSQL [explicit locking](https://www.postgresql.org/docs/16/explicit-locking.html), [INSERT ... ON CONFLICT](https://www.postgresql.org/docs/16/sql-insert.html#SQL-ON-CONFLICT), [Read Committed](https://www.postgresql.org/docs/16/transaction-iso.html#XACT-READ-COMMITTED), [`lock_timeout`](https://www.postgresql.org/docs/16/runtime-config-client.html#GUC-LOCK-TIMEOUT), Prisma [interactive transactions](https://www.prisma.io/docs/orm/prisma-client/queries/transactions#interactive-transactions), Node [`crypto.randomUUIDv7`](https://nodejs.org/api/crypto.html), the `argon2` npm README.

Plain language: the seed makes sure the two reserved slug rows exist, then locks them, then the demo user, then the canonical forms, always in that order, so two seeds started together queue instead of colliding. Passwords are hashed before the transaction opens. The seed decides whether the stored demo hash is acceptable by checking its shape first (it must be Argon2id with our exact parameters), then whether it verifies. Anything else is replaced, and the demo user's sessions are deleted in the same transaction. If the demo user changes between the early check and the locked check, the seed starts over, at most three times. Rejected: catching argon2 errors to detect corruption (messages and types are not uniform), `needsRehash` (returned `false` for `argon2i` and `argon2d` hashes with the locked numeric parameters), a loose Base64 pattern (let 1-character salt and digest values through to a throwing `verify`), upserting slug rows, catching a unique violation and continuing, hashing inside the transaction, and a failure hook in production code.

## 8. Review dispositions

Revisions 1 to 6 below are historical records of what was true at that revision (for example "not applied" or "needs owner approval"). Current status is in the header and section 5.

### Post-implementation notes (2026-12-20, after the first independent review of the implementation)

Findings confirmed against the checkout and applied inside the Module 2 slice. No schema, migration, dependency or Module 3 change.

| Finding | Disposition |
| ------- | ----------- |
| Field and submission writes were by id only; locking the parent `Form` row does not lock child rows | Writes are now `updateMany({ where: { id, formId } })` and a count other than 1 throws `SeedStaleStateError` (the seed retries). **Locking contract:** any later writer of `FormField` or `Submission` rows of a canonical form must lock the parent `Form` row first (the public submission path already holds it `FOR SHARE`). The seed does not lock child rows, which avoids new lock-order and deadlock risk |
| Concurrent-seed tests used `Promise.all`, which does not prove overlap | A side client holds a lock, both seeds start, `pg_stat_activity` must show two blocked seed connections, then the lock is released. The fresh-database test holds a `SHARE ROW EXCLUSIVE` table lock on `FormSlug` (no row exists to lock). Both assert that one seed needed a second attempt |
| Test harness created a new permanent random `FormSlug` per call | A fixed pool of four slugs (`seed-test-extra-1` to `-4`), inserted with `ON CONFLICT DO NOTHING` and reused once no form points at them. Five older random rows remain in existing local test databases until `npm run test:reset` |
| Persisted fixture check compared field ids globally | Per canonical slug: form properties, every field column, every submission's answers, `submittedAt` and `fieldsSnapshot`, and answer keys must belong to that form's own fields |
| Snapshot comparisons could print `passwordHash` and `tokenHash` | Snapshots store `md5(...)` of both. Equality is still compared in full |
| Lock-timeout assertion was a loose regex | Exact: `error.meta.driverAdapterError.cause.code === '55P03'`. Observed shape: `PrismaClientKnownRequestError`, code `P2010` |
| CI report guard defaulted missing counts to zero | Requires integer `numTotalTests`, `numPassedTests`, `numFailedTests`, `numPendingTests`, `numTodoTests`, `success === true`, at least one pass, zero failed, pending and todo, and total equal to passed. Observed locally in four cases, see `M1-verification.md` |
| `localeCompare` for the submission write order | Plain code-unit comparison, so the last write is `pf-sub-6` in every locale |
| `Tx` imported `ITXClientDenyList` from Prisma runtime internals | `Tx` is `Prisma.TransactionClient` from the generated client (the same type) |
| `options` is written as SQL `NULL` (`Prisma.DbNull`), while `fieldsSnapshot` carries JSON `null` | **Decision recorded.** A field without options is SQL `NULL` in `FormField.options`. Milestone 2 field routes must store it the same way |
| Demo user `name` | Applied only when the user is created. Reseed does not overwrite it. Owner has not decided whether reseed should restore it; this is the existing behavior, now asserted at creation |
| `npm run seed` did not generate the Prisma client | Script is `prisma generate && tsx prisma/seed.ts`, like `typecheck`, `test` and `build` |
| Every seed rewrites `Form.updatedAt` of canonical forms | Accepted. A deploy-time seed in Milestone 4 will bump it on every deploy |
| Prisma `timeout: 30_000` against stacked 25 s lock waits | Still unverified, accepted for Module 2. A second consecutive lock wait could end in Prisma's transaction timeout instead of `55P03` |

### Revision 7 (owner decisions)

| Item | Disposition |
| ---- | ----------- |
| D3, D4, D7, D10 approved by the owner | Recorded in the header. D4 was approved as a technical decision |
| Q3 approved | Applied to `M1-verification.md` with the approved wording plus the adapter facts |
| D11: no dependence on a manual run | Plan changed from "deferred, manual run required" to an automated CI step with a skipped-test guard (4.7). `M1-verification.md` row updated. The workflow edit is part of the Module 2 slice and must be named in the implementation approval |
| `SPEC.md` line 202 amendment | **Applied** after the owner's explicit "SPEC 202: apply" (2026-12-20). Text exactly as proposed in section 5 |

### Revision 6 (fifth review round)

| Review point | Disposition |
| ------------ | ----------- |
| Missing test for a canonical `seedKey` with an unexpected id (ChatGPT) | Accepted. Test row added in 4.7; the integrity check itself was already in 4.3 step 6 |
| Salt guarantee is for 0.45.3 only (Claude) | Already covered: exact pin plus the 22-character salt guard test |
| Check the `saltLength` claim yourself (Claude) | Done in revision 5 from the installed package; the owner can re-run `Select-String -Path server\node_modules\argon2\argon2.d.cts -Pattern "saltLength\|hashLength\|salt"` |
| Reviewer decisions on D3, D4, D7, D10, Q3, D11 and the SPEC edit | Recommendations only. The owner still has not stated them, so Q3 and the `SPEC.md` line 202 amendment remain **not applied** |

### Revision 5 (fourth review round)

| Review point | Disposition |
| ------------ | ----------- |
| `saltLength` is not a supported option (ChatGPT, blocker) | **Confirmed in the installed package** (`argon2.d.cts` has `hashLength` and `salt` only; `argon2.cjs` uses `randomBytes(16)`). Removed. My revision 4 claim that the experiment showed the option works was wrong, because the property is silently ignored. `hashLength: 32` stays |
| Regex `$` anchor, no `m` flag, trailing newline test (Claude 1) | Stated; trailing-newline and leading-space tests added |
| `pg_settings` unit asserted from memory (Claude 2) | Marked unverified; first implementation run pastes the observed value; exact equality |
| Native error messages must not be pinned (Claude 3) | Stated explicitly; tests assert outcomes only |
| Sampled `false` result needs a failure mode (Claude 4) | Failure mode written; Module 3 carry-forward extended |
| Default `npm test` must pass after the fresh-DB run (Claude 5) | `npm test` added after the fresh-DB step |
| D10 amendment duplicates line 203 (Claude 6) | Verified line 203; amendment shortened to the first clause plus "otherwise replace it" |
| Row widths (Claude 7) | Skipped, cosmetic |
| Reviewer decisions on D3, D4, D7, D10, Q3, D11, and the SPEC edit | Recommendations only. The owner has not stated them, so Q3 and the SPEC amendment are **not** applied |

### Revision 4 (third review round)

| Review point | Disposition |
| ------------ | ----------- |
| Pattern too loose, unbounded `+`, add length bound (Claude 1, ChatGPT M1) | Accepted. Strict pattern with exact lengths and canonical last-character sets; no unbounded quantifier. Verified: 300 of 300 fresh hashes match |
| Wrong-length part can make `verify` throw (Claude 2) | **Confirmed.** 1-character salt throws `Salt is too short`, 1-character digest throws `Output pointer is NULL`. Second matrix added; strict pattern rejects both before argon2 runs |
| D10 extends SPEC line 202 (Claude 3, ChatGPT D10) | Amendment text recorded in section 5, not applied. Needs explicit owner authorization. Reviewer approval is not owner approval |
| `lock_timeout` placement against `SET TRANSACTION` (Claude 4) | **Confirmed.** Adapter sends `BEGIN` then `SET TRANSACTION ISOLATION LEVEL` before the callback; `set_config` before it fails with `25001`. Step 0 now follows it; step 1 asserts both settings |
| Short lock timeout trips slow tests (Claude 5) | Only the lock-timeout test uses 500 ms; stated in 4.7 |
| Rollback trigger path (Claude 6) | Two variants, `UPDATE` and `INSERT`, tied to the pre-state |
| Fresh-DB test should report skipped (Claude 7) | `describe.skipIf`, reported as skipped |
| `needsRehash` claim overstated (Claude 8) | Reworded to the exact inputs tested |
| UUID literal shape (Claude 9) | Checked with a regex for ids `01`, `08`, `11`, `15`: valid UUID version 7, variant 8 |
| Long table rows (Claude 10) | Left as is; neighbouring rows are equally wide |
| Fresh-DB UUID assertion must check version and variant (ChatGPT 2) | Both asserted on the stored ids (`substr(id::text, 15, 1)` and `substr(id::text, 20, 1)`) |
| `lockTimeoutMs` validation (ChatGPT 3) | Integer 1 to 2 147 483 647, bound parameter via `set_config`; `0` rejected because it disables the timeout. Evidence from experiment. Per-acquisition semantics documented |
| Fresh-DB preconditions and `test:reset` (ChatGPT 4) | Empty `FormSlug` and absent demo user asserted; reset target and destructive effects documented from the source |
| D3, D4, D7, D10, Q3 approvals (reviewers) | Recorded as recommendations only. The owner has not stated these decisions |

### Revision 3 (second review round)

| Review point | Disposition |
| ------------ | ----------- |
| SPEC lines 86, 93, 204 mandate overwrite (Claude, withdrawn point 6) | Verified verbatim (`Get-Content SPEC.md` indexes 85, 92, 203) |
| `options` string needs backslash-escaped space, with a negative control (Claude 1) | **Confirmed by experiment.** Unescaped value fails; escaped works. Negative control added |
| UUIDv7 row unprovable in a database with permanent slug rows (Claude 2, ChatGPT 3) | Row reworded to the generator; new opt-in fresh-database test proves the real insert, concurrent first-ever seeds, and reuse, without deleting any permanent row |
| Opposite insert orders can deadlock (Claude 3) | Fixed: two inserts in lock order, step 2 |
| Malformed-hash proof too narrow (Claude 4, ChatGPT D4 qualification) | **Confirmed by experiment.** Types and messages vary (several `TypeError` messages, a plain `Error`, and some `false`). Revision 2's catch is replaced by `isLockedFormatHash`; matrix in 4.1 |
| Hash parameters not enforced (Claude 5, ChatGPT M1) | **Confirmed.** `verify` returns `true` for `m=4096`, `argon2i`, `argon2d`. `needsRehash` flags `m=4096` but not the variant, so it is rejected. New D10 (extends SPEC line 202) and a test |
| Rollback trigger details (Claude 6, ChatGPT 4) | Added: names, `WHEN` clause, create and drop lifecycle, lock note, exact-error and last-write assertions, fixed write order |
| Seed hang (Claude 7) | Added `SET LOCAL lock_timeout`, configurable, with a test. Prisma timeout behavior stays unverified |
| tsconfig, `rootDir`, `readEnv` (Claude 8) | Verified: no `rootDir` in `tsconfig.json`; `readEnv` needs only `DATABASE_URL`. Green `typecheck`, `lint`, `build` is shown at implementation |
| Ruleset discrepancy (Claude 9) | Verified live: `required_status_checks` includes `verify`. Doc corrected |
| Fixture constraints (Claude 10, ChatGPT 2) | Added: full draft with options, copy, ten submissions, `example.com` emails, fixed ids and past timestamps, option-membership check |
| Isolation fallback weakens the proof (ChatGPT 5) | Accepted: fallback removed from the test procedure |
| `seedKey` uniqueness explanation wrong (ChatGPT 6) | Accepted: identity is `(formId, seedKey)`, quoting `SPEC.md` lines 52 and 53 |
| Q3 wording (ChatGPT) | Adopted as the proposal; edit waits for the owner |
| D1 to D9 | Unchanged except D4 (redesigned) |
