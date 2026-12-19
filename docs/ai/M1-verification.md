# Milestone 1 verification

Status: not run. Actual result and PASS/FAIL stay empty until the owner executes each check.

Milestone 1 scope: foundation, auth, seed, CI, login/register, demo credential prefill, dashboard shell. Public form filling is out of scope.

| Check                        | Expected result                                                                                                                                                | Actual result | Evidence | PASS/FAIL |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------- | --------- |
| Health                       | `GET /api/health` reports process readiness and DB connectivity                                                                                                |               |          |           |
| Register                     | Valid 15+ character password creates a user and session cookie                                                                                                 |               |          |           |
| Register conflict            | Register with an existing normalized email returns `409`                                                                                                       |               |          |           |
| Email normalization          | Register and login treat trimmed mixed-case email as the same account                                                                                          |               |          |           |
| Register length              | Password shorter than 15 characters after NFC is rejected                                                                                                      |               |          |           |
| Register max length          | Password longer than 128 characters after NFC is rejected                                                                                                      |               |          |           |
| NFC equivalence              | Composed and decomposed Unicode forms of the same password authenticate after NFC                                                                              |               |          |           |
| Register blocklist           | Common password and `FormlineDemo2026!` are rejected for ordinary users                                                                                        |               |          |           |
| Password hashing             | Stored hashes are Argon2id encoded strings from `argon2@0.45.3`                                                                                                |               |          |           |
| Login                        | Valid credentials create a new session and set the cookie                                                                                                      |               |          |           |
| Unknown email                | Login returns a generic error and still performs a dummy hash                                                                                                  |               |          |           |
| Failed login limit           | 10 failed logins / 15 minutes / IP are limited; successful logins do not count                                                                                 |               |          |           |
| Account login throttle       | 10 failed logins / 15 minutes / `(IP, normalized email)` are limited; another IP can still sign in as demo                                                     |               |          |           |
| Register limit               | 5 registrations / hour / IP are limited                                                                                                                        |               |          |           |
| Current user                 | `GET /api/auth/me` returns the signed-in user                                                                                                                  |               |          |           |
| Unauthenticated              | Protected routes reject missing sessions                                                                                                                       |               |          |           |
| Logout                       | Logout deletes the server session and clears the cookie                                                                                                        |               |          |           |
| Cookie flags                 | Production cookie uses `__Host-formline_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`                                                  |               |          |           |
| Session storage              | Postgres stores a token hash, not the bearer token                                                                                                             |               |          |           |
| Idle timeout                 | Session older than 24 hours idle is rejected; `lastSeenAt` updates at most every 5 minutes                                                                     |               |          |           |
| Absolute timeout             | Session older than 7 days is rejected even if recently used                                                                                                    |               |          |           |
| Expired-session cleanup      | An expired or idle session is rejected and its row is deleted when encountered                                                                                 |               |          |           |
| Origin check                 | Mutating request with missing or foreign `Origin` is rejected                                                                                                  |               |          |           |
| Request header               | State-changing API request missing `X-Formline-Request: 1` is rejected                                                                                         |               |          |           |
| Body limit                   | Auth JSON body larger than 100kb is rejected                                                                                                                   |               |          |           |
| Zod rejection                | Malformed auth payload is rejected                                                                                                                             |               |          |           |
| Error bodies                 | API errors do not include stack traces                                                                                                                         |               |          |           |
| Log redaction                | Logs do not contain passwords, cookies, session tokens, or raw session ids                                                                                     |               |          |           |
| Seed                         | After extra demo forms, extra submissions, and a non-demo user exist, reseed restores canonical fixtures, preserves extras, and leaves other users unchanged   |               |          |           |
| Seed field keys              | Reseed keeps canonical `FormField.seedKey` values and field ids; restored submissions still match those field ids                                              |               |          |           |
| Seed isolation               | The seed transaction runs at PostgreSQL Read Committed, set explicitly on the Prisma transaction                                                               |               |          |           |
| Seed slug lock               | Seed locks the two reserved `FormSlug` rows `FOR UPDATE` in slug order before restoring fixtures                                                               |               |          |           |
| Seed form row lock           | When a canonical form exists, seed locks that `Form` row `FOR UPDATE` before restoring its fields or sample submissions                                        |               |          |           |
| Concurrent seed recreate     | After a canonical form row is removed from the database, two concurrent seed runs both succeed and finish with exactly one form attached to that reserved slug |               |          |           |
| Demo reserved slugs          | Seed creates reserved `FormSlug` rows for `product-feedback-survey` and `beta-waitlist`                                                                        |               |          |           |
| Slug namespace               | Inserting a duplicate `FormSlug.slug` fails at the database                                                                                                    |               |          |           |
| Form slug link               | Inserting a `Form` without `formSlugId` fails; each form points at exactly one `FormSlug`; `FormSlug` has no `formId`                                          |               |          |           |
| FormSlug never deleted       | Deleting a `Form` leaves its `FormSlug` row; deleting a referenced or unlinked `FormSlug` fails; `TRUNCATE` on `FormSlug` fails                                |               |          |           |
| FormSlug reserved check      | Canonical slugs with `reserved = false` fail; any other slug with `reserved = true` fails                                                                      |               |          |           |
| FormSlug immutable           | Updating `FormSlug.slug` or `FormSlug.reserved` to a different value fails; an upsert that writes the same values succeeds                                     |               |          |           |
| FormSlug migration           | Hand-written migration applies on empty PostgreSQL 16; `FormSlug` reject triggers and the reserved-slug `CHECK` exist afterwards                               |               |          |           |
| Canonical field ids          | Seed writes fixed canonical field ids; reseed keeps those ids                                                                                                  |               |          |           |
| Demo prefill                 | **Use Demo Account** fills credentials and does not auto-login                                                                                                 |               |          |           |
| Dashboard shell              | Signed-in user can open `/dashboard` and log out                                                                                                               |               |          |           |
| Prisma config                | `npx prisma generate` loads `server/prisma7.config.ts`                                                                                                         |               |          |           |
| Argon2 install               | `argon2@0.45.3` installs and hashes on Node 26.15.1 locally and in Docker                                                                                      |               |          |           |
| Docker runtime               | Image runs as non-root, generates the Prisma client during build, and `HEALTHCHECK` hits `GET /api/health`                                                     |               |          |           |
| Generated client ignore      | `server/generated/` is ignored by git                                                                                                                          |               |          |           |
| CSP                          | Built Angular app loads with the production CSP                                                                                                                |               |          |           |
| CI database                  | API tests use one disposable PostgreSQL 16 database per CI run, unique test data, and never `TRUNCATE`                                                         |               |          |           |
| CI extras                    | CI runs `npm audit` and gitleaks; Dependabot config and PR template exist                                                                                      |               |          |           |
| Typecheck, lint, test, build | All four commands succeed                                                                                                                                      |               |          |           |

## Owner commands

Do not treat these as already run. Working directories are noted per command.

Confirm published pins:

```bash
npm view @prisma/client@7.10.1 version
npm view prisma@7.10.1 version
npm view @prisma/adapter-pg@7.10.1 version
npm view express@5.3.0 version
npm view typescript@6.0.3 version
npm view @angular/core@22.3.4 version
npm view argon2@0.45.3 version
npm view pg@8.23.1 version
npm view dotenv@18.0.10 version
npm view prisma dist-tags
npm view express dist-tags
docker pull node:26.15.1-bookworm-slim
```

Milestone 1 commands will be added here when the scaffold exists. Until then, typecheck, lint, test, and build cannot run.

## Deferred to later milestones

Milestone 1 has auth routes only. These checks wait until the matching endpoints exist:

| Check                    | Milestone | Expected result                                                                                                                                                                                   |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership                | 2         | User B cannot read, edit, or delete User A's forms                                                                                                                                                |
| Demo lockout             | 2+        | Demo user cannot change email, change password, or delete itself, once those routes exist                                                                                                         |
| Slug suffix              | 2         | A colliding title slug gets a 4-character suffix                                                                                                                                                  |
| Reserved slug create     | 2         | Ordinary create cannot take `product-feedback-survey` or `beta-waitlist`                                                                                                                          |
| Slug immutable           | 2         | `PUT /api/forms/:id` cannot change the public slug                                                                                                                                                |
| Ordinary slug retire     | 2         | Deleting an ordinary form leaves its `FormSlug` row unlinked; the slug cannot be reused                                                                                                           |
| Canonical form protect   | 2         | Owner delete or unpublish of a form whose `FormSlug.reserved` is `true` returns `403` and `CANONICAL_FORM_PROTECTED`; a non-owner gets the existing non-owner response; those forms stay editable |
| Field id preserve        | 2         | `PUT /api/forms/:id` keeps existing field ids; reseed after a canonical field edit keeps submission `fieldId`s matching                                                                           |
| Concurrent slug create   | 2         | Two creates that request the same slug produce two different public slugs                                                                                                                         |
| Slug retry bound         | 2         | Exhausting 8 suffix retries rejects the create                                                                                                                                                    |
| Accent slug              | 2         | The title `café` produces the slug `cafe`                                                                                                                                                         |
| NFD slug limitation      | 2         | `Łódź` becomes `odz` and `Straße` becomes `stra-e`                                                                                                                                                |
| Non-Latin slug           | 2         | A title with no ASCII letters or digits after accent stripping produces the slug `form`                                                                                                           |
| Slug max length          | 2         | The final slug, including any suffix, is at most 64 characters                                                                                                                                    |
| Duplicate form           | 2         | Duplicate gets a new slug and new field ids                                                                                                                                                       |
| Form delete cascade      | 2         | Deleting a form deletes its submissions                                                                                                                                                           |
| Canonical stay published | 2         | Canonical demo forms remain published; their public URLs keep working; builder and dashboard hide Unpublish and Delete                                                                            |
| PUT field ownership      | 2         | `PUT` rejects a field id from another form, an unknown supplied field id, a client-supplied id for a new field, and duplicate field ids                                                           |
| PUT new field id         | 2         | A new field omits `id`; the server generates the id                                                                                                                                               |
| Form API slug            | 2         | `GET /api/forms` and `GET /api/forms/:id` return the slug from `FormSlug` and `isCanonical` from `FormSlug.reserved`                                                                              |
| Canonical reseed status  | 2         | If a canonical form is somehow `DRAFT` in the database, reseed sets it back to `PUBLISHED`                                                                                                        |
| Public slug              | 3         | `/f/:slug` and `GET /api/public/forms/:slug` resolve one published form; retired and unlinked reserved slugs return `404`                                                                         |
| Submission snapshot      | 3         | After a field is edited or deleted, the original submission still renders from `fieldsSnapshot`                                                                                                   |
| Submission definition    | 3         | Submission validation and `fieldsSnapshot` use one locked published field definition                                                                                                              |
| Seed form lock           | 3+        | Reseed `FOR UPDATE` locks on canonical `Form` rows serialize against public submissions that hold `FOR SHARE`                                                                                     |
| CSV mixed snapshots      | 3         | CSV columns are keyed by `(fieldId, snapshot label)`; historical columns follow earliest `submittedAt`, then submission `id`, then snapshot `order`; duplicate display labels are disambiguated   |

## What these checks cannot see

API tests do not prove live Render `X-Forwarded-For` behavior, GitHub branch protection, or Private Vulnerability Reporting. Those remain owner checks. Confirm `TRUST_PROXY_HOPS` on the live deploy in Milestone 4.

The `FormSlug` triggers stop ordinary application deletes and truncates. A table owner or superuser can still disable or drop them. They are a tripwire, not proof.
