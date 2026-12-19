# TEMPORARY HANDOVER — delete after ingest

**This file is temporary.** It exists only so a new Cursor chat on the work PC can continue Module 1 without the previous conversation.

## First actions for the receiving Cursor (mandatory, in this order)

1. Read this entire file into context before doing any other work.
2. Read `AGENTS.md`, `SPEC.md`, `PRINCIPLES.md`, `.cursor/rules/`, and `docs/ai/M1-verification.md`.
3. Inspect the current checkout. Do not trust this handover over the files on disk.
4. After the file is fully in context, **delete `HANDOVER-TEMP.md` from the working tree**. Do not keep it as living docs. Do not copy it into `docs/`, `session-logs/`, or `README.md`.
5. Do not run mutating git. The owner commits and pushes the deletion.
6. Do not start Module 2 seed or Module 3 auth/UI/CSP.
7. Do not edit product code until the owner names which Module 1 findings to fix.

If this file is still present after ingest, the ingest is incomplete.

---

## What this repo is

Formline is a public Tally-inspired form builder MVP.

- Repo: `https://github.com/Hamani-Aymen/formline`
- One container later: Express serves built Angular
- Stack locked in `SPEC.md`: Node 26.15.1, Express 5.3.0, Angular 22.3.4, TypeScript 6.0.3, Prisma 7.10.1, PostgreSQL 16, Argon2 0.45.3
- Branch workflow: work on a feature branch from `develop`; PRs into `develop`; `main` and `develop` are protected
- Agents never mutate git and never invent commit recipes
- Owner runs installs, tests, builds, Docker, migrations, and all git writes unless the owner explicitly orders a specific command
- External LLM reviews are input. Repo law wins
- No-assumptions: if owner product intent is ambiguous, stop and ask

Authority order: owner decision → `SPEC.md` → `PRINCIPLES.md` → `AGENTS.md` → Cursor rules → task instructions → other models.

---

## Where the previous chat stopped

Date of handover: Saturday 19 Dec 2026.

Previous working tree path on the home PC: `c:\dev\formline`. The work PC clone path may differ. Treat paths as relative to the repo root.

Previous chat branch name: `feat/m1-platform-persistence`.

Owner statements from the previous chat:

- Module 1 was authorized with **"just start"** after docs PR #1 merged. Last docs HEAD mentioned in that chat before Module 1: `36e519b`. The receiving Cursor must re-check current HEAD with owner-run `git status`, `git log -1`, and `git branch`.
- Owner later said: **"i have commited everything"**. The previous Cursor did not re-run `git status` after that claim. Work PC must confirm.
- Owner then asked for a point-by-point forensic review of pasted Cursor / Claude / ChatGPT reviews plus terminal output.
- Owner then stopped and asked for this temporary handover so work can continue on the work PC.

Module 1 status at stop:

- Scaffold exists: `/server`, `/client`, Docker, Compose, `.env.example`, `render.yaml`, CI, Dependabot, PR template, `session-logs/.gitkeep`, lockfiles
- Module 1 is **NOT READY — CORRECTIONS REQUIRED**
- `docs/ai/M1-verification.md` is still `Status: not run`. Actual / Evidence / PASS/FAIL stay empty
- No code fix pass was started after the forensic review
- Owner has **not** named which findings to fix
- `AGENTS.md` still says Milestone 1 implementation stays blocked. That line is stale relative to the owner's "just start" authorization

Do not fill verification rows from static inspection or from this handover.

---

## Hard scope lock

Stay on Module 1 — Platform and Persistence Foundation.

Module 1 SPEC list:

- Scaffold `/server`, `/client`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `render.yaml`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `.github/pull_request_template.md`, `session-logs/.gitkeep`
- Pin locked versions, Prisma 7, full schema, hand-written `FormSlug` migration
- `GET /api/health` is readiness: process up and DB responds. No separate liveness endpoint
- Docker image: server as non-root, `prisma generate` in the image, HEALTHCHECK on `/api/health`
- Angular production build and production CSP are Module 3
- Seed, password helper, reserved slug inserts for demo forms: Module 2
- Auth, cookies, rate limit behavior, login UI, dashboard: Module 3
- README: Milestone 4

Do not import NestJS, Redis, JWT, OpenAPI codegen, four-repo split, Playwright, or a second health endpoint from the ecommerce comparison repos.

ADR-001 is frozen. Do not reopen FormSlug architecture without concrete defect evidence.

Prisma config filename is locked: `server/prisma7.config.ts`. Do not rename it to `prisma.config.ts`.

Tests never `TRUNCATE`. FormSlug rows cannot be deleted.

---

## Repo inventory at handover

Root:

- `SPEC.md`, `PRINCIPLES.md`, `AGENTS.md`, `SECURITY.md`
- `.gitignore`, `.dockerignore`, `.gitattributes` (`* text=auto eol=lf`)
- `.env.example`
- `Dockerfile`, `docker-compose.yml`, `render.yaml`
- `package-lock.json` — **accidental empty stub**, `"packages": {}`. Not a workspace root
- `server/package-lock.json`, `client/package-lock.json` — exist
- No `README.md` (Milestone 4)
- No `.nvmrc`, no `.npmrc`
- No `.env` found in the home-PC tree
- `HANDOVER-TEMP.md` — this file; delete after ingest

`.github/`:

- `workflows/ci.yml`
- `dependabot.yml`
- `pull_request_template.md`
- `rulesets/protect-main-and-develop.json`

`docs/`:

- `adr/ADR-000_TEMPLATE.md`, `adr/ADR-001-public-form-slugs.md` (frozen)
- `ai/DOCS-FIRST-WORKFLOW.md`, `ai/M1-verification.md`

`server/`:

- `package.json` ESM, exact pins, engines `26.15.1`
- `tsconfig.json` includes `prisma7.config.ts` and generated
- `tsconfig.build.json` exists: `rootDir: "."`, `outDir: "dist"`, include `src/**/*.ts` + `generated/prisma/**/*.ts`, exclude `src/**/*.test.ts`
- `prisma7.config.ts` loads dotenv from cwd `../.env` then `.env`, `env("DATABASE_URL")`
- `prisma/schema.prisma` full six models, two enums, `uuid(7)`, no datasource `url` in schema
- `prisma/migrations/20261219120000_init/migration.sql` hand-written; `--create-only` was not run
- `src/env.ts`, `db.ts`, `app.ts`, `index.ts`
- tests: `health.test.ts` (200 only), `argon2.test.ts`, `form-slug.test.ts`
- `eslint.config.js`, `vitest.config.ts`
- `generated/` is gitignored and dockerignored

`client/`:

- Angular 22 shell, Tailwind, placeholder page: "Platform scaffold. Authentication lands in a later module."
- `polyfills: []`, no `zone.js`, `defaultConfiguration: production`
- `eslint.config.js` uses ESM `import`; `client/package.json` has no `"type": "module"`
- `npm test` is `node -e "console.log('Module 1 client has no unit tests')"`
- `npm run typecheck` is `ng build --configuration development`

`session-logs/.gitkeep` only.

Unlocked tool pins chosen during scaffold, present in lockfiles, **not recorded in SPEC**: Zod 4.6.7, Helmet 9.0.0, Vitest 5.1.2, Vite 8.4.4, ESLint 10.17.0, Tailwind 4.3.5, `@angular/cli` and `@angular/build` 22.3.2 while Angular core is 22.3.4.

SPEC-locked and present: Node 26.15.1, Angular 22.3.4, TypeScript 6.0.3, Express 5.3.0, Prisma packages 7.10.1, `pg` / `@types/pg` 8.23.1, argon2 0.45.3, dotenv 18.0.10, Docker digest `sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214`.

---

## Current implementation facts

`server/src/app.ts`:

- helmet with `contentSecurityPolicy: false`
- credentialed CORS always on, `origin: env.CLIENT_ORIGIN`
- `cookieParser()` mounted
- `express.json({ limit: "100kb" })` global
- `/api/health` runs `SELECT 1`; 200 `{ status: "ok", database: "up" }` or 503 `{ status: "error", database: "down" }`; catch is unlogged
- 404 `{ error: "NOT_FOUND" }`
- 500 handler: `_next` unused, `void err`, `{ error: "INTERNAL_ERROR" }`
- `express-rate-limit` is installed and unused

`server/src/env.ts`:

- dotenv from `process.cwd()` `../.env` then `.env`
- `DATABASE_URL` required
- `NODE_ENV` default `development`
- `CLIENT_ORIGIN` default `http://localhost:4200`, validated as URL
- `TRUST_PROXY_HOPS` default `"false"` in every `NODE_ENV`

`server/src/index.ts`:

- listen callback always logs `Formline server listening on ${env.PORT}`
- shutdown calls `server.close()` without awaiting, then `prisma.$disconnect()`

`server/src/db.ts`: `PrismaClient` with `PrismaPg({ connectionString })`. No connect timeout.

`server/src/form-slug.test.ts`:

- uses `process.env.DATABASE_URL`
- unique random slugs/emails
- negative cases use bare `rejects.toThrow()`
- includes `TRUNCATE TABLE "FormSlug"`
- trigger catalog query checks names only, not table / `tgenabled` / `tgtype`

Dockerfile:

- digest-pinned `node:26.15.1-bookworm-slim`
- build installs unpinned `python3 make g++`
- `npm ci`, copy `server/`, dummy `DATABASE_URL` for generate, `npx prisma generate && npm run build && npm prune --omit=dev`
- runtime copies `dist`, `generated`, `prisma`, `prisma7.config.ts`
- `USER node`, HEALTHCHECK hard-codes port 3000, `CMD node dist/src/index.js`
- Angular is not in the Module 1 image

Compose:

- `postgres:16` floating tag
- ports `"5432:5432"` and `"3000:3000"` with no host IP
- app `NODE_ENV=production`, `CLIENT_ORIGIN=http://localhost:4200`
- no named volume, no migrate job, no app healthcheck
- app waits only for Postgres `pg_isready`

Render:

- free web + free Postgres 16
- `NODE_ENV=production`, `TRUST_PROXY_HOPS=1`, `DATABASE_URL` from DB
- no `CLIENT_ORIGIN`, no migrate / pre-deploy command

CI:

- `actions/checkout@v7`, `actions/setup-node@v7` with Node 26.15.1
- Postgres 16 service
- `npm ci` both packages, prisma generate, migrate deploy, typecheck, lint, server test, builds, `npm audit --omit=dev`, gitleaks last
- no `permissions:` block, no concurrency, no timeout, no Docker build
- client test is the placeholder echo

`.dockerignore` already has `**/node_modules`, `.env`, `.env.*`, `server/generated`, `docs`. A bare `node_modules` claim from older reviews is false.

`.gitignore` ignores `.env`, `.env.*` except `.env.example`, `node_modules/`, `dist/`, `.angular/`, `*.tsbuildinfo`, `server/generated/`, `client/dist/`. It does not ignore lockfiles or workflows. It does not explicitly ignore `client/out-tsc` or `session-logs/*`.

---

## Owner runs already seen on the home PC

Local Node was **`v22.19.0`**, npm `11.9.0`. Locked Node is `26.15.1`. Angular packages require `^22.22.3 || ^24.15.0 || >=26.0.0`, so 22.19.0 is below Angular's floor. Installs warned `EBADENGINE` and continued.

No `.env` was present. Prisma commands logged `injected env (0) from ..\.env` and `.env`.

| Command                                         | Seen result                                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `server` `npm install --save-exact`             | completed; **3 high** severity vulnerabilities                                                                  |
| `server` `npm ci`                               | completed; 3 high vulnerabilities                                                                               |
| `npx prisma generate`                           | failed: `prisma7.config.ts` loaded; `Cannot resolve environment variable: DATABASE_URL`                         |
| `npx prisma migrate deploy`                     | same DATABASE_URL failure                                                                                       |
| `server` `npm run typecheck` / `test` / `build` | failed because they start with `prisma generate`                                                                |
| `server` `npm run lint`                         | failed: `server/src/app.ts` `40:56` `'_next' is defined but never used`                                         |
| `client` `npm install --save-exact`             | completed; 0 vulnerabilities; Angular EBADENGINE warnings                                                       |
| `client` `npm ci`                               | failed: `EPERM` unlinking `@tailwindcss/oxide-win32-x64-msvc` native binary                                     |
| `client` typecheck / lint / build               | failed: `ng` / `eslint` not recognized after broken `npm ci`                                                    |
| `client` `npm test`                             | printed placeholder and exited 0 — not a real test PASS                                                         |
| `docker build -t formline-m1 .`                 | **succeeded**. Context transfer `234.03kB`. Linux `npm ci` inside image succeeded. generate + build + prune ran |
| `docker run ... formline-m1`                    | printed dotenv inject 0 and `Formline server listening on 3000`                                                 |

Not seen:

- `GET /api/health`
- Docker `HEALTHCHECK` inspect
- non-root `id`
- Argon2 hash inside the image
- successful local migrate
- `prisma migrate diff`
- manual trigger proof in psql
- typecheck / test / build success
- CI
- `npm ls` Prisma 7.10.1
- full `npm audit` text
- browser bootstrap of Angular

Prisma **did** load `prisma7.config.ts`. Failure was missing `DATABASE_URL`, not a missing config file.

Docker generate succeeded because the Dockerfile sets a dummy `DATABASE_URL`. Local generate failed because that variable was absent.

"Listening on 3000" is not a health PASS.

---

## Forensic verdict

**NOT READY — CORRECTIONS REQUIRED.**

Also **BLOCKED BY MISSING EVIDENCE** on every runtime row the owner has not successfully run.

Keep architecture. Do not redesign FormSlug. Do not fill M1 verification PASS/FAIL.

### Blocking items to put in front of the owner

1. Use Node `26.15.1` for spec verification. Current home-PC Node 22.19.0 cannot satisfy engines or Angular's floor.
2. Create local `.env` from `.env.example` (not committed). Then generate, migrate, typecheck, test, build.
3. Fix server lint `_next` in `server/src/app.ts`.
4. Repair client install after Windows `EPERM`, then typecheck / lint / build.
5. After Docker starts, hit `/api/health`, inspect health, `id`, Argon2 in-image. Listening is insufficient.
6. Tests: remove `TRUNCATE`; replace bare `toThrow()` with constraint / SQLSTATE / trigger message; isolate test DB or accept permanent local FormSlug pollution. SPEC does not define a separate local test DB. FormSlug rows cannot be deleted.
7. Production credentialed CORS contradicts `SPEC.md` request security: "Do not enable credentialed CORS in production". Current Docker/Compose image sets `NODE_ENV=production` and still enables credentialed CORS.
8. Production / Compose / Render never migrate. Runtime image prunes Prisma CLI. Health is `SELECT 1`, so an unmigrated DB can still look "up" if Postgres answers. Production migrate path is unresolved.
9. Accidental root `package-lock.json` empty stub.
10. Server install reported 3 high vulnerabilities; audit output was not reviewed.

Owner has not yet chosen which of these to fix first. Ask. Do not start a silent fix pass.

### Owner decisions still open

- Whether local tests get a separate `formline_test` DB and a name guard
- How production migrations run on Render, given Prisma CLI is a pruned devDependency
- Whether Compose Postgres gets a named volume
- Whether Compose ports bind `127.0.0.1`
- Whether Render free plans are acceptable
- Whether `TRUST_PROXY_HOPS` production default `1` belongs in env parsing now
- Whether Module 1 CORS must already match the production same-origin rule, or stay scaffold until Module 3. SPEC already states the production rule
- Whether unlocked tool pins get recorded in SPEC
- Whether CI should SHA-pin Actions. SPEC does not require SHA pins
- Whether `npm audit --omit=dev` is the intended audit policy. SPEC says CI runs `npm audit`

---

## Review claims that are false against this checkout

- Rename `prisma7.config.ts` to `prisma.config.ts`. SPEC requires `prisma7.config.ts`. Owner run loaded that file.
- `tsconfig.build.json` is missing. It exists and Docker `npm run build` succeeded.
- `.dockerignore` only matches root `node_modules`. File has `**/node_modules`. Docker context was 234kB.
- `render.yaml`, `docker-compose.yml`, `.env.example`, `session-logs/` are outside Module 1. SPEC Module 1 lists them.
- Lockfiles are still missing. `server/package-lock.json` and `client/package-lock.json` exist after owner install. Earlier "no lockfiles" reviews are stale.
- `@types/pg` 8.23.1 matching `pg` 8.23.1 is suspicious. Both are SPEC pins.
- Client production `ng build` in CI is automatically a Module 3 violation. SPEC defers Angular **Docker** production build and CSP to Module 3, not necessarily a local/CI client build.
- Ecommerce "no lockfiles / not built Docker" comparison is stale for this tree: lockfiles exist and `docker build` succeeded.

---

## Confirmed defects and gaps (keep this register)

Use these IDs if the owner asks for another point-by-point pass. Re-verify against the work-PC checkout.

### A

- A1 Prisma filename: **refuted**. Keep `prisma7.config.ts`.
- A2 `tsconfig.build.json`: **refuted** as missing.
- A3 `.dockerignore`: **refuted** as root-only `node_modules`.
- A4 `.gitignore`: inspected. Gaps vs a stricter list: no `client/out-tsc`, no `session-logs/*` + `!.gitkeep`. Lockfiles and workflows are not ignored.
- A5 TRUNCATE test: **confirmed defect**. SPEC forbids TRUNCATE in tests. Bare `toThrow()` can pass from FK even without the trigger.
- A6 bare `rejects.toThrow()`: **confirmed weak**.
- A7 error handling / global JSON 100kb: **confirmed**. JSON 100kb / 413 in SPEC is auth-route scoped for Module 3. 500 handler swallows errors.
- A8 unused middleware: cors and cookie-parser are mounted; rate-limit unused. SPEC backend stack lists them. Credentialed CORS is always on.
- A9 lint `_next`: **confirmed by owner output**.
- A10 files outside Module 1: **refuted**.
- A11 version provenance: unlocked pins came from scaffold registry lookups; owner install resolved them. Still not in SPEC.
- A12 `--create-only`: **confirmed process deviation**. SQL hand-written. Drift not verified.
- A13 duplicated files: **refuted** for the working tree.

### B

- B1 email uniqueness is case-sensitive in DB. SPEC says stored trimmed and lowercased. No CHECK. App normalization lands later.
- B2 FK indexes missing except unique `Form.formSlugId`. SPEC does not require extra indexes.
- B3 reserved CHECK can fail with 23514, not 23505. Module 2 create retry must not treat only unique violations.
- B4 trigger does not freeze `FormSlug.id`. SPEC names `slug` and `reserved`.
- B5 table owner can disable triggers. Documented as limitation in M1 verification.
- B6 `CREATE OR REPLACE FUNCTION` used.
- B7 `TIMESTAMP(3)` without time zone. TZ round-trip not tested.
- B8 schema statically matches locked model. `uuid(7)` is client-generated; SQL has no DB default. Apply not verified.
- B9 CHECK hard-codes the two SPEC slugs.
- B10 `UNIQUE(formId, seedKey)` allows multiple NULLs. Matches "unique per form when present".
- B11 `.gitattributes` has `* text=auto eol=lf`. No extra `*.sql` rule.
- B12 `CREATE SCHEMA IF NOT EXISTS "public"` present. Empty-DB apply not verified.
- B13 tests share `DATABASE_URL`. No test DB isolation. Permanent FormSlug pollution is real.

### C

- C1 dotenv logs inject 0; paths use cwd.
- C2 listen callback ignores a possible error argument. Not tested.
- C3 health is SELECT 1; 503 untested; unlogged; no timeout; schema not required by SPEC health contract.
- C4 shutdown does not await `server.close()`.
- C5 Docker process started. First query / health not requested.
- C6 trust proxy default is always `"false"`. SPEC production default is `1`. Render sets `"1"`.
- C7 missing tests: 503, 404, malformed JSON, env, Argon2 encoded params.
- C8 Docker started, but `dist/generated` vs copied `generated/` was not inspected. Hypothesis that wasm assets are missing is **unverified**.
- C9 ESLint recommended only; `no-floating-promises` off. `no-explicit-any` is error.

### D

- D1 HEALTHCHECK hard-codes 3000. Render injects PORT.
- D2 apt build tools unpinned; necessity unverified; absent from runtime stage.
- D3 runtime copies prisma files; CLI pruned; cannot migrate.
- D4 dummy DATABASE_URL is build-stage only. `docker inspect` not run.
- D5 Compose publishes all interfaces with `formline/formline`.
- D6 Compose/Render never migrate.
- D7 Render free plans, missing CLIENT_ORIGIN, no PORT pin. Live Render not verified.
- D8 `id`, health, Argon2-in-image, image size: not seen. Digest matches SPEC.

### E

- E1 no workflow permissions.
- E2 floating Action major tags.
- E3 Gitleaks runs last.
- E4 `npm audit --omit=dev`. Server install: 3 high.
- E5 no Docker CI, no migrate diff, no pin guard.
- E6 CI checks are not required status checks yet. Owner GitHub setting after CI is stable.
- E7 Dependabot ignores Prisma majors only.
- E8 no timeout / concurrency.
- E9 client test is a no-op.

### F

- F1 client eslint ESM without `"type": "module"`. Lint never started after failed `npm ci`.
- F2 CLI/build 22.3.2 vs core 22.3.4. `ng build` never succeeded in pasted runs.
- F3 no favicon/`public/`, no budgets.
- F4 zoneless config. Browser bootstrap not verified.
- F5 no angular-eslint.
- F6 `.angular/` is gitignored. Post-build status not seen.

### G

- G1 lockfiles exist. Sampled resolved URLs are `registry.npmjs.org`. Server 443 resolved + 443 integrity. Client 504 + 504. No `git+` / `file:` matches.
- G2 Docker Linux `npm ci` succeeded. Windows client `npm ci` failed EPERM. CI Linux not run.
- G3 no ERESOLVE seen. No `--force`.
- G4 no `.npmrc`. engines advisory only.
- G5 Prisma lockfile has `hasInstallScript: true`. Full script inventory not enumerated.
- G6 Prisma packages 7.10.1 in lockfile. `@prisma/engines-version` 8.1.0-... is an internal Prisma 7 dependency, not Prisma 8 CLI. Owner `npx prisma -v` not pasted.
- G7 server 3 high; full audit text not pasted. Client install 0 vulns.

### H

- H1 M1 verification still not run; command section incomplete and duplicates `migrate deploy`.
- H2 unlocked pins not in SPEC.
- H3 no job-application wording found in searched files.
- H4 `AGENTS.md` still says M1 blocked.
- H5 `session-logs/` has `.gitkeep` only. `git ls-files` not run on home PC after commit claim.
- H6 do not invent commit splits/recipes.
- H7 claims: seen = owner terminal excerpts and file contents. Unseen = successful migrate/tests/health/Argon2/CI.

### Forensic IDs

- DB-01 isolation gap confirmed.
- DB-02 SQL present; live enforcement not verified; tests incomplete (no nonexistent formSlugId, no two-forms-one-slug, no user-delete cascade).
- DB-03 CHECK SQL matches SPEC; positive reserved inserts untested; migrate not applied in pasted output.
- DB-04 triggers declared; tests weak; TRUNCATE test invalid as proof.
- DB-05 static schema/SQL mostly consistent; `--create-only` unused; apply and drift unverified.
- DB-06 SQL looks PG16 compatible statically; empty apply unverified.
- DB-07 extra FK indexes optional, not SPEC-required.
- DB-08 no FormSlug architecture defect found statically.
- SRV-01 production credentialed CORS confirmed vs SPEC.
- SRV-02 production trust-proxy default not 1 unless env set.
- SRV-03 dotenv inject 0; `.env` absent.
- SRV-04 200 coded; 503 untested; SELECT 1 is the locked contract.
- SRV-05 no connect-before-listen; health is readiness gate.
- SRV-06 shutdown race confirmed.
- SRV-07 silent errors confirmed; 500 body has no stack.
- SRV-08 global 100kb parser exists; SPEC 413 is Module 3 auth-route scoped.
- DK-01 tsconfig.build exists; Docker build succeeded; runtime asset completeness unverified.
- DK-02 generate runs twice; Docker succeeded.
- DK-03 ignore rules include `**/node_modules` and `.env*`.
- DK-04 Argon2 in image not verified.
- DK-05 digest matches SPEC; apt unpinned; built arch not inspected.
- DK-06 `USER node` set; `id` not run.
- DK-07 HEALTHCHECK Node fetch port 3000; container health not inspected.
- DK-08 ports on all interfaces.
- DK-09 no named Postgres volume.
- DK-10 Compose app is production with localhost CLIENT_ORIGIN.
- CI-01 lockfiles exist; CI not run.
- CI-02 pins exist; peer compatibility not executed.
- CI-03 `--omit=dev` excludes build tools.
- CI-04 no explicit permissions.
- CI-05 major tags; SHA not required by SPEC.
- CI-06 client test no-op; CI not executed.
- CI-07 later failure skips Gitleaks.
- CI-08 Postgres 16 service configured; not observed.
- RN-01 free plans are owner decision.
- RN-02 production migrate path absent.
- RN-03 Render missing CLIENT_ORIGIN and explicit PORT.
- RN-04 live Render validation not done.
- ANG-01..05 client verify blocked by failed `npm ci` on home PC.
- DOC-01 verification empty/incomplete.
- DOC-02 gitignore inspected.
- DOC-03 Module 1 files present plus empty root lockfile. No Module 2/3 features.
- DOC-04 no seed/auth/login/dashboard. Helmet CSP off, matching Module 1.

Additional 1–20 from the forensic paste remain as previously assessed: several are unverified runtime risks; TRUNCATE/`toThrow()` false-pass is confirmed; Render free-plan data expiry is an owner decision.

---

## Work PC startup checklist

Receiving Cursor prepares commands. Owner executes.

1. Confirm Node is `26.15.1` and npm matches. Angular needs at least 22.22.3 if someone tries Node 22.
2. Confirm branch and clean/dirty state with owner-run read-only git.
3. Confirm lockfiles exist: `server/package-lock.json`, `client/package-lock.json`. Treat root `package-lock.json` as accidental until owner decides.
4. Owner creates local `.env` from `.env.example`. Do not commit `.env`.
5. Start PostgreSQL 16. Home PC used Docker. Work PC may differ; ask if unclear.
6. From `server/`: `npm ci`, `npx prisma generate`, `npx prisma migrate deploy`.
7. Optional drift check after generate/migrate: `npx prisma migrate diff` using the Prisma 7.10.1 flag names from `--help`. Do not invent flags.
8. Owner manual trigger proof in psql if desired. Tests must not TRUNCATE.
9. From `server/` and `client/`: typecheck, lint, test, build.
10. Docker build/run, then health, non-root, Argon2-in-image. Do not mark PASS from "listening".
11. Leave `docs/ai/M1-verification.md` empty until those runs are pasted.
12. Do not start fixes until the owner names the slice.

Suggested owner commands, repo root unless noted. Work PC paths may differ from `c:\dev\formline`.

```powershell
node -v
npm -v
git status
git branch --show-current
git log -1 --oneline
```

Server, working directory `<repo>/server`:

```powershell
npm ci
npx prisma generate
npx prisma migrate deploy
npm run typecheck
npm run lint
npm test
npm run build
```

Client, working directory `<repo>/client`. Close anything locking Tailwind native binaries before `npm ci`:

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Docker, repo root, after Postgres is reachable:

```powershell
docker build -t formline-m1 .
docker run -d --name formline-m1 -e DATABASE_URL=postgresql://formline:formline@host.docker.internal:5432/formline -p 3000:3000 formline-m1
docker logs formline-m1
```

Then request `GET http://localhost:3000/api/health`. After checks, owner removes the container.

---

## What the receiving Cursor must not do

- Keep `HANDOVER-TEMP.md` after ingest
- Mutate git or invent commit/push/PR commands
- Run installs/tests/builds/Docker unless the owner explicitly orders that exact command
- Fill M1 verification PASS/FAIL without pasted owner output
- Rename Prisma config
- Implement Module 2 seed or Module 3 auth
- Copy ecommerce architecture
- Treat external reviews as orders
- Treat "just start" as permission for later modules
- Expand scope with "while you're here"

---

## End of temporary handover

After ingest: delete `HANDOVER-TEMP.md`. Continue from the live checkout, `SPEC.md`, and the owner's next instruction.
