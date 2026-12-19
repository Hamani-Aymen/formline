# Milestone 1 verification

Status: not run. Actual result and PASS/FAIL stay empty until the owner executes each check.

Milestone 1 scope: foundation, auth, seed, CI, login/register, demo credential prefill, dashboard shell. Public form filling is out of scope.

| Check                        | Expected result                                                                                                                                                          | Actual result | Evidence | PASS/FAIL |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- | -------- | --------- |
| Health                       | `GET /api/health` reports DB connectivity                                                                                                                                |               |          |           |
| Register                     | Valid 15+ character password creates a user and session cookie                                                                                                           |               |          |           |
| Register length              | Password shorter than 15 characters after NFC is rejected                                                                                                                |               |          |           |
| Register blocklist           | Common password and `FormlineDemo2026!` are rejected for ordinary users                                                                                                  |               |          |           |
| Password hashing             | Stored hashes are Argon2id encoded strings from `argon2@0.45.3`                                                                                                          |               |          |           |
| Login                        | Valid credentials create a new session and set the cookie                                                                                                                |               |          |           |
| Unknown email                | Login returns a generic error and still performs a dummy hash                                                                                                            |               |          |           |
| Failed login limit           | 10 failed logins / 15 minutes / IP are limited; successful logins do not count                                                                                           |               |          |           |
| Account login throttle       | 10 failed logins / 15 minutes / `(IP, normalized email)` are limited; another IP can still sign in as demo                                                               |               |          |           |
| Register limit               | 5 registrations / hour / IP are limited                                                                                                                                  |               |          |           |
| Current user                 | `GET /api/auth/me` returns the signed-in user                                                                                                                            |               |          |           |
| Unauthenticated              | Protected routes reject missing sessions                                                                                                                                 |               |          |           |
| Logout                       | Logout deletes the server session and clears the cookie                                                                                                                  |               |          |           |
| Cookie flags                 | Production cookie uses `__Host-formline_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`                                                            |               |          |           |
| Session storage              | Postgres stores a token hash, not the bearer token                                                                                                                       |               |          |           |
| Idle timeout                 | Session older than 24 hours idle is rejected; `lastSeenAt` updates at most every 5 minutes                                                                               |               |          |           |
| Absolute timeout             | Session older than 7 days is rejected even if recently used                                                                                                              |               |          |           |
| Origin check                 | Mutating request with missing or foreign `Origin` is rejected                                                                                                            |               |          |           |
| Request header               | State-changing API request missing `X-Formline-Request: 1` is rejected                                                                                                   |               |          |           |
| Zod rejection                | Malformed auth payload is rejected                                                                                                                                       |               |          |           |
| Seed                         | Seed is transactional and idempotent; restores two canonical forms and 6 + 4 submissions; preserves extra demo-owned forms and submissions; leaves other users unchanged |               |          |           |
| Demo prefill                 | **Use Demo Account** fills credentials and does not auto-login                                                                                                           |               |          |           |
| Dashboard shell              | Signed-in user can open `/dashboard` and log out                                                                                                                         |               |          |           |
| Prisma config                | `npx prisma generate` loads `server/prisma7.config.ts`                                                                                                                   |               |          |           |
| Argon2 install               | `argon2@0.45.3` installs and hashes on Node 26.15.1 locally and in Docker                                                                                                |               |          |           |
| CSP                          | Built Angular app loads with the production CSP                                                                                                                          |               |          |           |
| CI database                  | API tests use disposable PostgreSQL 16, not production                                                                                                                   |               |          |           |
| Typecheck, lint, test, build | All four commands succeed                                                                                                                                                |               |          |           |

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
```

Milestone 1 commands will be added here when the scaffold exists. Until then, typecheck, lint, test, and build cannot run.

## Deferred to later milestones

Milestone 1 has auth routes only. These checks wait until the matching endpoints exist:

| Check        | Milestone | Expected result                                                                           |
| ------------ | --------- | ----------------------------------------------------------------------------------------- |
| Ownership    | 2         | User B cannot read, edit, or delete User A's forms                                        |
| Demo lockout | 2+        | Demo user cannot change email, change password, or delete itself, once those routes exist |
| Public slug  | 3         | `/f/:slug` and `GET /api/public/forms/:slug` resolve one published form                   |

## What these checks cannot see

API tests do not prove live Render `X-Forwarded-For` behavior, GitHub branch protection, or Private Vulnerability Reporting. Those remain owner checks. Confirm `TRUST_PROXY_HOPS` on the live deploy in Milestone 4.
