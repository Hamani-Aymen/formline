# Milestone 1 verification

Status: Module 1 local rows filled from runs on 2026-12-20 (Node 26.15.1). Agent runs and owner runs are named in each Evidence cell. The two CI rows were filled from the first GitHub Actions run on PR #2 (green, head `a634eac`). Module 2 and 3 rows stay empty until those modules run.

Milestone 1 scope: foundation, auth, seed, CI, login/register, demo credential prefill, dashboard shell. Public form filling is out of scope.

Milestone 1 is implemented as three vertical modules, in order:

1. Platform and Persistence Foundation
2. Demo Data and Seed Lifecycle
3. Authentication and Authenticated Application Shell

Each module is reviewed on its own. Milestone 1 then gets one final review of the whole milestone.

| Check                                    | Module | Expected result                                                                                                                                                | Actual result | Evidence | PASS/FAIL |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------- | --------- |
| Health | 1 | `GET /api/health` reports process readiness and DB connectivity: `200` when the database answers, `503` `{"status":"error","database":"down"}` within 5 s when it does not (the health query is bounded at 4 s and the database connection timeout is 5 s) | `200` `{"status":"ok","database":"up"}` with the DB up (Compose on `3000`, container on `PORT=10000`). DB container stopped: `503` `{"status":"error","database":"down"}` in 3.9 to 4.1 s over three tries, and `200` again after the DB restarted. Unroutable DB host (`10.255.255.1`): `503` in 4.0 to 4.1 s over three tries. An earlier 5.1 s measurement predates the 4 s health bound and no longer applies | Agent Docker and Compose runs, 2026-12-20 (failure timings re-measured on the final image). `server/src/app.test.ts` (503, 4 s timeout, late rejection) in `npm test`: 6 files, 50 tests passed | PASS |
| Prisma config                            | 1      | `npx prisma generate` loads `server/prisma7.config.ts`                                                                                                         | `prisma generate` printed `Loaded Prisma config from prisma7.config.ts.` and generated the client to `.\generated\prisma` | Owner `npm test` run, 2026-12-20 (`prisma generate && vitest run`) | PASS |
| Argon2 install                           | 1      | `argon2@0.45.3` installs and hashes on Node 26.15.1 locally and in Docker                                                                                      | Local: `argon2.test.ts` passed. Image: `$argon2id$v=19$m=19456,t=2,p=1$d true` from the documented one-liner. The image loads the `prebuilds/` binary, not a compiled one | Owner `npm test` run; agent Docker run, 2026-12-20 | PASS |
| Docker runtime | 1 | Image runs as non-root, generates the Prisma client during build, and `HEALTHCHECK` hits `GET /api/health` on the container `PORT` (checked on `3000` and on a non-default `PORT`) | `uid=1000(node)`. Build runs `npx prisma generate && npm run build`. Docker health `healthy` on `3000` and on `PORT=10000` (`/api/health` ok on both). `docker stop` 1.1 s, exit 0 | Agent final Compose and `docker run` sequence, 2026-12-20. Logs showed `Formline server listening on 3000` before the health call | PASS |
| Generated client ignore                  | 1      | `server/generated/` is ignored by git                                                                                                                          | `git status --ignored` lists `!! server/generated/`; `git ls-files server/generated` returns 0 files | Agent run, 2026-12-20 | PASS |
| Slug namespace                           | 1      | Inserting a duplicate `FormSlug.slug` fails at the database                                                                                                    | Duplicate `FormSlug.slug` insert fails with a unique violation (`23505`) | `server/src/form-slug.test.ts`: 18 tests passed in the owner `npm test` run on a freshly reset `formline_test` | PASS |
| Form slug link                           | 1      | Inserting a `Form` without `formSlugId` fails; each form points at exactly one `FormSlug`; `FormSlug` has no `formId`                                          | `FormSlug` has no `formId` column. A `Form` without `formSlugId` fails (not-null). A `Form` pointing at a nonexistent slug fails (foreign key). Two forms on the same slug fail (unique) | `server/src/form-slug.test.ts` ("Form to FormSlug link" group), owner run, 2026-12-20 | PASS |
| FormSlug never deleted | 1 | Deleting a `Form` or its owner `User` leaves the `FormSlug` row; deleting a referenced or unlinked `FormSlug` is rejected by the delete trigger. The applied database has an enabled statement-level `BEFORE TRUNCATE` trigger on `public."FormSlug"` backed by the rejecting function, verified by `pg_catalog` inspection. Tests and checks never execute `TRUNCATE` | Deleting a form or its owner leaves the slug row. Deleting a slug is rejected. Catalog shows the enabled `BEFORE TRUNCATE` trigger `form_slug_no_truncate`. Owner-run `BEGIN; TRUNCATE "FormSlug" CASCADE; ROLLBACK;` raised `FormSlug rows cannot be deleted or truncated` from `formline_forbid_form_slug_removal()` | `server/src/form-slug.test.ts` (owner run); owner `psql` output, 2026-12-20. The tests never execute `TRUNCATE` | PASS |
| FormSlug reserved check                  | 1      | Canonical slugs with `reserved = false` fail; any other slug with `reserved = true` fails                                                                      | Canonical slugs with `reserved = false` and other slugs with `reserved = true` are rejected (check violation) | `server/src/form-slug.test.ts`, owner run, 2026-12-20 | PASS |
| FormSlug immutable                       | 1      | Updating `FormSlug.slug` or `FormSlug.reserved` to a different value fails; an upsert that writes the same values succeeds                                     | Changing `slug` or `reserved` is rejected by the update trigger; an upsert writing the same values succeeds | `server/src/form-slug.test.ts`, owner run, 2026-12-20 | PASS |
| FormSlug migration | 1 | Hand-written migration applies on empty PostgreSQL 16 with no drift against `schema.prisma`; the three `FormSlug` triggers (table, timing, event, enabled state) and the validated reserved-slug `CHECK` exist afterwards | `20261219120000_init` applied on empty PostgreSQL 16 databases (agent `migrate deploy`; owner `npm run test:reset`: `Database reset successful`). `prisma migrate diff` reported no difference. Catalog assertions found the three triggers (enabled) and the validated `CHECK` | Agent runs, 2026-12-20. Owner `test:reset` output. `server/src/form-slug.test.ts` catalog assertions | PASS |
| CI database | 1 | API tests use one disposable PostgreSQL 16 database per CI run named `formline_test`, unique test data, and never `TRUNCATE` | GitHub Actions run on PR #2 (`pull_request`, head `a634eac`): the PostgreSQL 16 service container initialised (`Initialize containers`, 17 s), then `Generate Prisma client`, `Apply migrations` and `Test server` succeeded (`Test server` 3 s). Locally the same suite passes 50/50 against `formline_test` | Run `50612262661`, job `verify`, conclusion `success`, 1m47s. Read by the agent with `gh run view`; the owner saw `All checks were successful` in `gh pr checks --watch`. The workflow does not run `TRUNCATE` | PASS |
| Test database guard | 1 | Tests and `npm run test:reset` refuse to run unless `TEST_DATABASE_URL` is a `postgresql:` or `postgres:` URL, its host is loopback (`localhost`, `127.0.0.1`, `[::1]`), and it names a database called `formline_test`. There is no bypass flag, and refusal messages never echo the URL. The development database is never written by tests | `test-database.test.ts`: 9 tests passed (scheme, loopback host, name, no URL echo). `npm run test:reset` against `formline` was refused before Prisma ran. Against `formline_test` it reset successfully | Owner `npm test` and `npm run test:reset`; agent refusal run, 2026-12-20 | PASS |
| CI extras                                | 1      | CI runs `npm audit` and gitleaks; Dependabot config and PR template exist                                                                                      | GitHub Actions run on PR #2: `Gitleaks` (action) succeeded in 2 s, `Audit server` and `Audit client` succeeded, and `Build Docker image` succeeded in 50 s. Locally: `npm audit` 0 vulnerabilities in both packages, Gitleaks 8.30.1 CLI scanned 110 commits and the HEAD tree (67 files) with no leaks. `.github/dependabot.yml` and `.github/pull_request_template.md` exist | Run `50612262661` step list (read with `gh run view`, 2026-12-20); agent local runs the same day | PASS |
| Typecheck, lint, test, build             | 1      | All four commands succeed for the module 1 scaffold                                                                                                            | Server: lint, typecheck, build, and `npm test` (6 files, 50 tests) all exit 0. Client: lint, typecheck and build exit 0. Client `npm test` is only `console.log('Module 1 client has no unit tests')`, so it is N/A | Fresh `npm ci` then all commands on Node 26.15.1, agent run, 2026-12-20; owner `npm test` run | PASS (client test N/A) |
| Shared password helper                   | 2      | Module 2 writes one helper for NFC, Argon2id hashing, and password verification; seed uses it for the demo password                                            |               |          |           |
| Demo session revoke                      | 2      | If reseed replaces the demo password hash, existing demo sessions are deleted in the same seed transaction as the hash update                                  |               |          |           |
| Seed                                     | 2      | After extra demo forms, extra submissions, and a non-demo user exist, reseed restores canonical fixtures, preserves extras, and leaves other users unchanged   |               |          |           |
| Seed field keys                          | 2      | Reseed keeps canonical `FormField.seedKey` values and field ids; restored submissions still match those field ids                                              |               |          |           |
| Seed isolation                           | 2      | The seed transaction runs at PostgreSQL Read Committed, set explicitly on the Prisma transaction                                                               |               |          |           |
| Seed slug lock                           | 2      | Seed locks the two reserved `FormSlug` rows `FOR UPDATE` in slug order before restoring fixtures                                                               |               |          |           |
| Seed form row lock                       | 2      | When a canonical form exists, seed locks that `Form` row `FOR UPDATE` before restoring its fields or sample submissions                                        |               |          |           |
| Concurrent seed recreate                 | 2      | After a canonical form row is removed from the database, two concurrent seed runs both succeed and finish with exactly one form attached to that reserved slug |               |          |           |
| Demo reserved slugs                      | 2      | Seed creates reserved `FormSlug` rows for `product-feedback-survey` and `beta-waitlist`                                                                        |               |          |           |
| Canonical field ids                      | 2      | Seed writes fixed canonical field ids; reseed keeps those ids                                                                                                  |               |          |           |
| Canonical reseed status                  | 2      | If a canonical form is somehow `DRAFT` in the database, reseed sets it back to `PUBLISHED`                                                                     |               |          |           |
| Password hashing                         | 2      | Stored demo hashes are Argon2id encoded strings from `argon2@0.45.3` with the locked parameters `m=19456,t=2,p=1`                                              |               |          |           |
| Malformed stored hash                    | 2      | A stored hash that is not strictly locked-format (`isLockedFormatHash` false: exact salt and digest lengths, canonical unpadded Base64), for every shape in the two plan matrices (`TypeError` and plain `Error` throwers, and values `argon2.verify` returns `false` for), does not crash seed: seed replaces the hash and deletes demo sessions in the seed transaction. No argon2 error is caught by seed |               |          |           |
| Nonconforming valid hash                 | 2      | A stored hash that verifies the demo password but uses other parameters (`m=4096`) or another variant (`argon2i`, `argon2d`) is replaced by a locked-format hash and demo sessions are deleted in the same transaction (owner decision D10, approved; `SPEC.md` line 202 amended) |               |          |           |
| Seed lock timeout                        | 2      | A seed blocked on a lock longer than `lockTimeoutMs` fails with `55P03` and the database is unchanged. The seed transaction asserts both `transaction_isolation = read committed` and `lock_timeout` took effect. `lockTimeoutMs` outside 1 to 2147483647 or non-integer is rejected before a transaction opens                                                          |               |          |           |
| Fresh database slug creation             | 2      | On a database with no `FormSlug` rows and no demo user (opt-in test `FORMLINE_FRESH_DB_TEST=1`; reported as skipped otherwise), two concurrent first-ever seeds both succeed, both reserved rows exist with `reserved = true` and ids with UUID version 7 and RFC variant (`8`, `9`, `a`, `b`), and later seeds keep their ids. Run automatically in CI on the fresh service database by a dedicated step before `Test server`, with a guard that fails the step if any test was skipped (owner decision D11: no dependence on a manual run). The default `Test server` step then passes on the seeded database. Local reproduction (`npm run test:reset` first) is optional |               |          |           |
| Stale state redo                         | 2      | If the demo user's existence or hash differs between the pre-transaction check and the locked read in the seed transaction (hash changed, user deleted, user created), seed rolls back and redoes the check, at most 3 attempts, without hashing inside the transaction |               |          |           |
| Seed user row lock                       | 2      | Seed locks the demo `User` row `FOR UPDATE` after the slug locks and before the canonical `Form` locks (order: slugs, user, forms)                             |               |          |           |
| Seed lock order                          | 2      | PostgreSQL shows seed holds `beta-waitlist` before it waits on `product-feedback-survey` (`NOWAIT` probes in both directions)                                  |               |          |           |
| Seed rollback atomicity                  | 2      | A test-only database trigger raises on the final canonical submission write (`pf-sub-6`), after the hash update, session delete and other fixture writes, in both the `UPDATE` path (row exists) and the `INSERT` path (row deleted). The test asserts the exact injected error, that it names the final write, and that the full demo snapshot equals the pre-seed snapshot |               |          |           |
| Canonical ownership integrity            | 2      | A canonical form owned by a non-demo user, a fixed canonical field id on a different form, or a field on the canonical form with a canonical `seedKey` but an unexpected id, makes seed fail loudly with a dedicated error and write nothing                         |               |          |           |
| Slug id UUIDv7                           | 2      | The id generator seed uses (`crypto.randomUUIDv7()`) yields UUIDv7 values (unit test). The database-level proof that inserted reserved rows carry UUIDv7 ids is the "Fresh database slug creation" row, because `formline_test` permanently holds the slug rows |               |          |           |
| Concurrent first run                     | 2      | Two concurrent seed runs with no demo user both succeed and finish with exactly one demo user (user creation happens after the slug locks)                      |               |          |           |
| Typecheck, lint, test, build             | 2      | All four commands succeed after module 2                                                                                                                       |               |          |           |
| Register                                 | 3      | Valid 15+ character password creates a user and session cookie                                                                                                 |               |          |           |
| Register conflict                        | 3      | Register with an existing normalized email returns `409`                                                                                                       |               |          |           |
| Email normalization                      | 3      | Register and login treat trimmed mixed-case email as the same account                                                                                          |               |          |           |
| Register length                          | 3      | Password shorter than 15 characters after NFC returns `400`                                                                                                    |               |          |           |
| Register max length                      | 3      | Password longer than 128 characters after NFC returns `400`                                                                                                    |               |          |           |
| NFC equivalence                          | 3      | Composed and decomposed Unicode forms of the same password authenticate after NFC                                                                              |               |          |           |
| Register blocklist                       | 3      | Common password and `FormlineDemo2026!` return `400` for ordinary users                                                                                        |               |          |           |
| Auth uses shared helper                  | 3      | Register, login, and dummy unknown-email verification import the module 2 helper and do not copy NFC, Argon2id hashing, or verification                        |               |          |           |
| Register password hashing                | 3      | Stored registered-user hashes are Argon2id encoded strings from `argon2@0.45.3`                                                                                |               |          |           |
| Login                                    | 3      | Valid credentials create a new session and set the cookie                                                                                                      |               |          |           |
| Unknown email                            | 3      | Login returns `401` with a generic body and still performs a dummy hash                                                                                        |               |          |           |
| Wrong password                           | 3      | Login with a known email and wrong password returns `401` with the same generic body as unknown email                                                          |               |          |           |
| Failed login limit                       | 3      | 10 failed logins / 15 minutes / IP return `429`; successful logins do not count                                                                                |               |          |           |
| Account login throttle                   | 3      | 10 failed logins / 15 minutes / `(IP, normalized email)` return `429`; another IP can still sign in as demo                                                    |               |          |           |
| Register limit                           | 3      | 5 registrations / hour / IP return `429`                                                                                                                       |               |          |           |
| Current user                             | 3      | `GET /api/auth/me` returns the signed-in user                                                                                                                  |               |          |           |
| Demo password replace invalidates cookie | 3      | Establish a valid demo session, then reseed so the demo password hash is replaced; that same cookie cannot access a protected route and receives `401`         |               |          |           |
| Unauthenticated                          | 3      | Protected routes return `401` when the session is missing, invalid, expired, or idle                                                                           |               |          |           |
| 401 challenge omission                   | 3      | Protected-route, unknown-email login, and wrong-password login `401` responses send no `WWW-Authenticate` header                                               |               |          |           |
| Login 401 stays on login                 | 3      | A `401` from `POST /api/auth/login` shows the generic login error and leaves the client on `/login`; it does not use the signed-out redirect to `/login`       |               |          |           |
| Logout                                   | 3      | Logout deletes the server session and clears the cookie                                                                                                        |               |          |           |
| Cookie flags                             | 3      | Production cookie uses `__Host-formline_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`                                                  |               |          |           |
| Session storage                          | 3      | Postgres stores a token hash, not the bearer token                                                                                                             |               |          |           |
| Idle timeout                             | 3      | Session older than 24 hours idle returns `401`; `lastSeenAt` updates at most every 5 minutes                                                                   |               |          |           |
| Absolute timeout                         | 3      | Session older than 7 days returns `401` even if recently used                                                                                                  |               |          |           |
| Expired-session cleanup                  | 3      | An expired or idle session returns `401` and its row is deleted when encountered                                                                               |               |          |           |
| Origin check                             | 3      | Mutating request with missing or foreign `Origin` returns `403`                                                                                                |               |          |           |
| Request header                           | 3      | State-changing API request missing `X-Formline-Request: 1` returns `403`                                                                                       |               |          |           |
| Body limit                               | 3      | Auth JSON body larger than 100kb returns `413`                                                                                                                 |               |          |           |
| Zod rejection                            | 3      | Malformed auth payload returns `400`                                                                                                                           |               |          |           |
| Error bodies                             | 3      | API errors do not include stack traces                                                                                                                         |               |          |           |
| Log redaction                            | 3      | Logs do not contain passwords, cookies, session tokens, or raw session ids                                                                                     |               |          |           |
| Demo prefill                             | 3      | **Use Demo Account** fills credentials and does not auto-login                                                                                                 |               |          |           |
| Dashboard shell                          | 3      | Signed-in user can open `/dashboard` and log out                                                                                                               |               |          |           |
| Angular Docker build                     | 3      | The production image builds the Angular app and Express serves those static assets                                                                             |               |          |           |
| CSP                                      | 3      | Built Angular app loads with the production CSP                                                                                                                |               |          |           |
| Typecheck, lint, test, build             | 3      | All four commands succeed after modules 2 and 3                                                                                                                |               |          |           |

## Owner commands

Do not treat these as already run. Use Node `26.15.1` (`node -v` must print `v26.15.1`). Tests write permanent `FormSlug` rows, so they only run against a database named `formline_test`. Reset that database with `npm run test:reset` (in `server/`) when it accumulates test data.

Confirm published pins (any directory):

```powershell
npm view @prisma/client@7.10.1 version
npm view prisma@7.10.1 version
npm view @prisma/adapter-pg@7.10.1 version
npm view express@5.3.0 version
npm view typescript@6.0.3 version
npm view @angular/core@22.3.4 version
npm view argon2@0.45.3 version
npm view pg@8.23.1 version
npm view dotenv@18.0.10 version
docker pull node:26.15.1-bookworm-slim
```

One-time setup, repository root. `.env` is gitignored; Prisma and the server read the repository-root `.env` only:

```powershell
Copy-Item .env.example .env
docker compose up -d db
docker compose exec -T db psql -U formline -d formline -c "CREATE DATABASE formline_test"
```

Server, working directory `server/`:

```powershell
npm ci
npx prisma -v
npx prisma generate
npx prisma migrate deploy
$env:DATABASE_URL = "postgresql://formline:formline@localhost:5432/formline_test"; npx prisma migrate deploy; Remove-Item Env:DATABASE_URL
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
npm run typecheck
npm run lint
npm test
npm run build
npm ls prisma @prisma/client @prisma/adapter-pg pg argon2
npm audit
```

- `npx prisma -v` must show `7.10.1` and `Loaded Prisma config from prisma7.config.ts`.
- `prisma generate` needs `DATABASE_URL`; create `.env` first.
- `migrate diff` exits `0` when the migrated database matches `schema.prisma`.
- To reset test data, run `npm run test:reset` yourself. It applies the same guard as the tests (database `formline_test`, loopback host) and then runs `prisma migrate reset --force` against that database only. Prisma refuses `migrate reset` from an AI agent session without explicit owner consent, so the owner runs it.

Client, working directory `client/`. The client `npm test` is a placeholder echo. Record it as N/A, never as PASS:

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm audit
```

Docker, repository root, with `docker compose up -d db` running:

```powershell
docker build -t formline-m1 .
docker run -d --name formline-m1 --network formline_default -e DATABASE_URL=postgresql://formline:formline@db:5432/formline -p 127.0.0.1:3000:3000 formline-m1
docker logs formline-m1
curl.exe -i http://127.0.0.1:3000/api/health
docker inspect --format '{{.State.Health.Status}}' formline-m1
docker exec formline-m1 id
docker exec formline-m1 node -e "import('argon2').then(async (a)=>{const h=await a.hash('image-check',{type:a.argon2id,memoryCost:19456,timeCost:2,parallelism:1});console.log(h.slice(0,32), await a.verify(h,'image-check'))})"
docker rm -f formline-m1
```

Repeat the run with `-e PORT=10000 -p 127.0.0.1:10000:10000` and confirm `/api/health` and the Docker health status on that port. Read the container logs before the health response: "listening" alone is not a health result.

`FormSlug` trigger and `CHECK` evidence comes from the `pg_catalog` assertions in `server/src/form-slug.test.ts`. Nothing in the repository executes `TRUNCATE`.

One-time behavioural proof that `TRUNCATE` is rejected, owner-run, on the disposable `formline_test` database only. The transaction is rolled back. This is not a test and must never move into the test suite:

```powershell
'BEGIN; TRUNCATE "FormSlug" CASCADE; ROLLBACK;' | docker compose exec -T db psql -U formline -d formline_test
```

`CASCADE` pulls in every referencing table, so a foreign key cannot be what stops it. The proof counts only if the error text is `FormSlug rows cannot be deleted or truncated`. Any other error proves nothing.

## Notes and known limits

- The test guard checks the database name (`formline_test`) and a loopback host. It does not identify the server. Anything on `localhost` named `formline_test` is accepted.
- `formline_test` is permanent-by-design for `FormSlug`. The canonical-slug test inserts `product-feedback-survey` and `beta-waitlist` there with `reserved = true`. Module 2 seed tests must expect those two rows to already exist.
- Tests delete the users they create (their forms cascade). They never delete `FormSlug` rows. Use `npm run test:reset` to start from an empty schema.
- `.npmrc` in `server/` and `client/` sets `save-exact=true` (future saves are exact) and `engine-strict=true` (npm rejects installs whose `engines` do not match the running Node). Both `package.json` files declare `"engines": { "node": "26.15.1" }`, and all current direct dependencies are exact versions. The refusal was observed in both packages: `npm ci --dry-run` on Node 24.18.0 failed with `EBADENGINE` (required `26.15.1`, actual `v24.18.0`) in `server/` and in `client/`.
- Both `npm ci` runs (npm `11.21.3`) print `npm warn install-scripts … not yet covered by allowScripts`. In `server/` the packages named are `@prisma/engines`, `argon2`, `esbuild` and `prisma`. In `client/` they are `@parcel/watcher`, `esbuild`, `lmdb` and `msgpackr-extract`. Under npm 11 this is advisory and the scripts still run. npm 12 blocks unapproved dependency install scripts by default (a skipped script still lets the install succeed). Before moving to npm 12 or a Node build that bundles it, review which scripts are necessary, approve only those in `allowScripts` (`npm install-scripts approve <pkg>`), and rerun clean installs and builds. Do not approve every package blindly. No dependency changed in Module 1.
  - Observed for `server/` only: `npm ci --ignore-scripts` in a temporary copy still installed, `argon2` hashed and verified with the project parameters (`argon2` ships `prebuilds/` for `linux-x64`, `win32-x64` and others, and its declared install script is `node-gyp-build`), `prisma -v` printed `7.10.1`, and `esbuild` loaded. `prisma generate`, the test suite and the `client/` install were not run in that mode, so this is not a proof that an npm 12 install works end to end.
  - The image has no `build/Release` for `argon2`, only `prebuilds/`, and the runtime stage has no `gcc`, `make` or `python3`. Whether the unpinned `python3 make g++` in the build stage of the `Dockerfile` is still needed was not tested.
- The `{ "error": "NOT_FOUND" | "BAD_REQUEST" | "PAYLOAD_TOO_LARGE" | "INTERNAL_ERROR" }` bodies are placeholders. The API error envelope is decided in Module 3.
- The `effect` override in `server/package.json` pins `effect` to `3.22.6` under `@prisma/config` only, because `@prisma/config@7.10.1` pins `3.20.0` (ReDoS advisory GHSA-7589-6fvf-x4pw). Remove it when the locked Prisma version no longer pins a vulnerable `effect`.
- The health timeout bounds the HTTP response (4 s), not the database operation. `Promise.race` does not cancel the losing query, so a hung database can keep a pooled connection busy after the `503`. Repeated probes against a hung database could exhaust the pool. Accepted for Module 1.
- The runtime image contains a Prisma CLI by accident (optional peer of `@prisma/client`). `prisma migrate status` was observed failing in the image as built: OpenSSL is missing and the non-root user cannot write engine files. `migrate deploy` itself was not run there. The image is not a validated migration runner. Production migration delivery is a separate decision.

## Carry-forward to later modules

Facts and obligations found in Module 1 that Modules 2 and 3 inherit. They authorize nothing by themselves.

- **Milestone 2, ordinary form-create route:** reserved-slug rejection and suffix retry on the `FormSlug.slug` unique conflict only. A reserved-slug `CHECK` violation (`23514`) is not a concurrency retry. (Reworded from "Module 2, slug retry" on owner approval of Q3, 2026-12-20: Milestone 1 Module 2, the seed, has no ordinary slug insert and never retries.) Identify the constraint from the error metadata that the pinned Prisma and `@prisma/adapter-pg` expose: for `23505` the adapter provides `constraint.index`; `23514` arrives as a generic `postgres` error without the constraint name (`adapter-pg@7.10.1`, `mapDriverError`). Check what Prisma surfaces, for example `P2002`, before assuming a raw PostgreSQL error.
- **Module 2, seed tests:** `formline_test` already contains the two canonical slugs (`product-feedback-survey`, `beta-waitlist`) after the Module 1 tests. Seed tests must expect them.
- **Later modules, indexes:** review query patterns and existing indexes for `Session(userId)`, `Form(userId)` and `Submission(formId)`. PostgreSQL does not automatically index referencing foreign-key columns, and the Module 1 migration does not create these. Add indexes where the expected queries or measured plans justify them.
- **Before Module 3, local development:** decide how browser requests from the Angular dev server reach the API for cookie-auth development. The Compose API is production-like (`NODE_ENV=production`) and does not enable CORS, so direct cross-origin requests from `localhost:4200` are unsupported. An Angular dev-server `/api` proxy or a separate local non-production API configuration are possible approaches.
- **Before the first deployment that needs database migrations:** decide production migration delivery. The runtime image is not a validated migration runner (see the notes above). This is a deployment gate, not a gate on Module 2 development.
- **Module 3, email:** trim and lowercase email on register and on login (`SPEC.md` stores it trimmed and lowercased).
- **Module 3, malformed stored hash:** `argon2.verify` on a corrupt stored hash may return `false`, throw `TypeError` (several different messages), or throw a plain `Error` (observed 2026-12-20, matrix in `M1-module-2-plan.md`). Login must reuse `verifyPassword` (NFC normalization) and must wrap the verify call so that any throw, including on a malformed stored hash or an unexpected throw on a well-formed one (a sampled `false` is not a proof), yields the generic `401`, never a `500`, and is logged without the hash or the password. `isLockedFormatHash` enforces the current demo-seed policy only; login must **not** use it as a blanket gate for real accounts, or a future parameter change would lock out users with valid older hashes. Module 3 must explicitly decide how valid legacy hashes are handled (accept, rehash on success, or reject).
- **Module 3 or later, `Session(userId)` index:** revisit when logout-all or session cleanup exists. Module 2 adds no index (see `M1-module-2-plan.md`).
- **Module 3, demo password:** test that replacing the demo password hash invalidates an existing demo cookie (see the Module 2 "Demo session revoke" row).
- **Module 3, error envelope:** decide the API error envelope before building auth routes. Current bodies are placeholders.
- **Ruleset record (done in the Module 1 PR):** `.github/rulesets/protect-main-and-develop.json` now matches the live ruleset (`required_reviewers: []` and `require_extra_approval_for_unattributed_changes: true` were live-only) and adds a `required_status_checks` rule for `verify` (GitHub Actions app id `15368`, `strict_required_status_checks_policy: false`). The JSON is a record. The live ruleset (id `29976577`) required `verify` only after the owner applied the JSON in GitHub. Update 2026-12-20: `gh api repos/Hamani-Aymen/formline/rulesets/29976577` shows `enforcement: active` and a `required_status_checks` rule with context `verify` (integration id `15368`), `updated_at` 2026-12-20T12:39:45+01:00, so a red `verify` now blocks merges to `main` and `develop`.

## Deferred to later milestones

Milestone 1 has auth routes only. These checks wait until the matching endpoints exist:

| Check                      | Milestone | Expected result                                                                                                                                                                                                                    |
| -------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership                  | 2         | User B cannot read, edit, or delete User A's forms. A missing form and User A's form both return `404` to User B. Those two responses are indistinguishable                                                                        |
| Demo lockout               | 2+        | Demo user cannot change email, change password, or delete itself, once those routes exist                                                                                                                                          |
| Slug suffix                | 2         | A colliding title slug gets a 4-character suffix                                                                                                                                                                                   |
| Reserved slug create       | 2         | Ordinary create cannot take `product-feedback-survey` or `beta-waitlist`                                                                                                                                                           |
| Slug immutable             | 2         | `PUT /api/forms/:id` cannot change the public slug                                                                                                                                                                                 |
| Ordinary slug retire       | 2         | Deleting an ordinary form leaves its `FormSlug` row unlinked; the slug cannot be reused                                                                                                                                            |
| Canonical form protect     | 2         | Owner delete or unpublish of a form whose `FormSlug.reserved` is `true` returns `403` and `CANONICAL_FORM_PROTECTED`; a missing form or a non-owner gets `404`; those forms stay editable                                          |
| Ordinary form mutate       | 2         | An owner can still unpublish and delete an ordinary form whose `FormSlug.reserved` is `false`                                                                                                                                      |
| Field id preserve          | 2         | `PUT /api/forms/:id` keeps existing field ids; reseed after a canonical field edit keeps submission `fieldId`s matching                                                                                                            |
| Concurrent slug create     | 2         | Two creates that request the same slug produce two different public slugs                                                                                                                                                          |
| Slug retry bound           | 2         | Exhausting 8 suffix retries rejects the create                                                                                                                                                                                     |
| Accent slug                | 2         | The title `café` produces the slug `cafe`                                                                                                                                                                                          |
| NFD slug limitation        | 2         | `Łódź` becomes `odz` and `Straße` becomes `stra-e`                                                                                                                                                                                 |
| Non-Latin slug             | 2         | A title with no ASCII letters or digits after accent stripping produces the slug `form`                                                                                                                                            |
| Slug max length            | 2         | The final slug, including any suffix, is at most 64 characters                                                                                                                                                                     |
| Duplicate form             | 2         | Duplicate gets a new slug and new field ids                                                                                                                                                                                        |
| Duplicate canonical form   | 2         | Duplicating a canonical form inserts a new `FormSlug` with `reserved = false`, creates a `DRAFT` form, and returns `isCanonical = false`                                                                                           |
| Form delete cascade        | 2         | Deleting a form deletes its submissions                                                                                                                                                                                            |
| Canonical builder controls | 2         | Builder hides Unpublish and Delete on canonical forms                                                                                                                                                                              |
| PUT field ownership        | 2         | `PUT` rejects a field id from another form, an unknown supplied field id, a client-supplied id for a new field, and duplicate field ids                                                                                            |
| PUT new field id           | 2         | A new field omits `id`; the server generates the id                                                                                                                                                                                |
| Form API slug              | 2         | `GET /api/forms` and `GET /api/forms/:id` return the slug from `FormSlug` and `isCanonical` from `FormSlug.reserved`. Canonical forms return `true`. Ordinary forms return `false`. Values are not taken from title or slug string |
| Public slug                | 3         | `/f/:slug` and `GET /api/public/forms/:slug` resolve one published form; retired and unlinked reserved slugs return `404`                                                                                                          |
| Canonical dashboard        | 3         | Dashboard hides Delete and Unpublish on canonical forms                                                                                                                                                                            |
| Canonical public URLs      | 3         | Canonical public URLs resolve to published forms                                                                                                                                                                                   |
| Submission snapshot        | 3         | After a field is edited or deleted, the original submission still renders from `fieldsSnapshot`                                                                                                                                    |
| Submission definition      | 3         | Submission validation and `fieldsSnapshot` use one locked published field definition                                                                                                                                               |
| Response ownership         | 3         | User B cannot read User A's submissions or CSV. A missing form and User A's form both return `404` to User B. Those two responses are indistinguishable                                                                            |
| Seed form lock             | 3+        | Reseed `FOR UPDATE` locks on canonical `Form` rows serialize against public submissions that hold `FOR SHARE`                                                                                                                      |
| CSV mixed snapshots        | 3         | CSV columns are keyed by `(fieldId, snapshot label)`; historical columns follow earliest `submittedAt`, then submission `id`, then snapshot `order`; duplicate display labels are disambiguated                                    |

## What these checks cannot see

API tests do not prove live Render `X-Forwarded-For` behavior, GitHub branch protection, or Private Vulnerability Reporting. Those remain owner checks. Confirm `TRUST_PROXY_HOPS` on the live deploy in Milestone 4.

The `FormSlug` triggers stop ordinary application deletes and truncates. A table owner or superuser can still disable or drop them. They are a tripwire, not proof.
