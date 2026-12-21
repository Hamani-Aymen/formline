# Temporary handover (2026-12-21)

**Instruction for the agent that reads this (home PC):** read this whole file and the remediation plan, then summarize the state to the owner in your own words, then **delete this file** (`docs/ai/HANDOVER-TEMP.md`) with the file-delete tool. Do not use git to remove it; the owner handles git. Keep the to-do list in the chat before deleting.

Branch `feat/m1-module-3-auth-shell`. Source of truth: `docs/ai/M1-module-3-remediation-plan.md` (decisions R-D1 to R-D11, findings F1 to F19, tests T1 to T11, status notes after section 5).

Standing rules: no git writes by the agent (the owner commits), the owner runs every command and pastes output, never claim a pass without seen output, never read `.env`, no new dependencies without approval, docs first, ask the owner on product-intent questions.

## State

Steps 1 to 5 of the remediation plan are written. Owner-run results seen on 2026-12-21:

- Client: typecheck, lint (no `MODULE_TYPELESS_PACKAGE_JSON` warning), 55 tests, build (main 247.03 kB) with `fonts: false` removed and `eslint.config.mjs`.
- Server: typecheck and lint clean (both run before the last edit to `auth-http.test.ts`); `npm test` 234 passed, 1 skipped; `npm audit` 0 vulnerabilities.
- S12 (`server/src/auth/session-concurrency.test.ts`) passed: isolation `read committed`, (a)+(d), (b), (c)+(e).
- Correction found by the run: `body-parser` decodes `br`, so the unsupported-encoding tests use `Content-Encoding: compress`; compressed-body tests use the raw `fetch` helper `rawLogin`.

Many files are new and untracked (`auth.service.ts`, both repositories, `request-context.ts`, `static-dir.ts`, `testing/query-log.ts`, several tests). Check `git status` before committing.

## To do next (from the latest reviews, checked against the repo)

1. Server production build and Docker smoke are not verified. Run in `server/`: `npm run build`. Then the Docker block in `docs/ai/M1-verification.md` (now with `-e CLIENT_ORIGIN=...`). `curl.exe -i http://127.0.0.1:3000/` must return the app HTML (exercises `requireBuiltClient`). Record "not yet verified" in the plan until done.
2. R-D11 has only a unit test (`clientKey({ ip: undefined })` throws). Add an HTTP-level test that a request with no client address gets 500, without a new production seam if possible (for example a bare Express app around `createAuthRouter` and `errorHandler`, with a middleware that defines `req.ip` as undefined). If impractical, correct the claim in the plan.
3. Rename the `brotli` helper in `auth-http.test.ts` (it now sends `compress`).
4. After edits, rerun server `npm run typecheck`, `npm run lint`, `npm test`.
5. `repositories.test.ts`: the rollback test only shows the held session survives a failing INSERT (the insert runs before the delete), so it would pass without a transaction. Strengthen it so the second operation fails and the new session is rolled back.
6. Plan wording: Step 1 status still says "Step 2 needs its own owner approval" (stale); the Step 5 `fonts` revert is no longer conditional (build passed); S12 SQL checks are "SQL shape", not exact predicates; `SHOW transaction_isolation` ran through the Prisma pool, not the blocked connection.
7. `docker-compose.yml` comment "Safari may not" is unverified; mark it unverified or remove it until the browser check.
8. O5 (`replaceForLogin` as one atomic repository operation) was applied without an explicit owner answer; the owner should ratify it in the plan.
9. Two session tests share the label `S11d`; relabel if the plan treats them separately.

## Open owner decisions

- R-D7 (Compose reachable at `http://localhost:3000` only): unanswered.
- R-D9 (register leaves an already-held session alone): unanswered.
- O1a, O1b, O2, O3, O4, O5 per the plan.
- DV6 (stale rows in `docs/ai/M1-module-3-plan.md`: D1, D6, D9, D22, 8.2, 8.3, S2, S11): not started, docs-only. Do not start unless asked.

## Step 6 (owner acceptance)

Browser walkthrough I2, CSP console check J3, Compose `Secure`-cookie check, Render Blueprint validation, CI on the head commit, client `npm audit` (not run this round). The `formline-smoke` container may still be running; stopping it needs the owner's OK.
