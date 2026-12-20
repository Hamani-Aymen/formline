# TEMPORARY: Module 2 review handoff

**Delete this file before the squash merge.** It exists only to carry work between machines and must not land in `develop` or `main`.

Written 2026-12-20, about 22:30. Nothing in section 1 to 3 has been applied yet. The only commands run for this document were read-only greps and `git` reads that checked the reviewers' claims.

Inputs: three reviews pasted by the owner after the last implementation round (Claude; ChatGPT on the harness and tests; ChatGPT on the plan). Each finding below says what the review claimed, what the checkout shows, and what is left to do.

## 0. Context for the next agent (read first)

- Task: Milestone 1, Module 2 (demo data and seed lifecycle). Plan: `docs/ai/M1-module-2-plan.md`. Evidence table: `docs/ai/M1-verification.md`. Implementation lives in `server/src/seed/`, `server/src/password.ts`, `server/src/testing/seed-harness.ts`, `server/prisma/seed.ts`, plus one CI step in `.github/workflows/ci.yml`.
- Repository rules still apply on the other machine: agents never run mutating git (`add`, `commit`, `push`, `restore`, ...) and never write commit recipes unless the owner asks in the current message. The owner commits, pushes and merges.
- Terminal rule: the owner may allow commands in a given session. Ask or check the current message before running anything.
- State when this was written: the six files from the last round (`seed-fresh-db.test.ts`, `seed-rollback.test.ts`, `seed.test.ts`, `seed-harness.ts`, the plan and the verification doc) were already committed by the owner. `git diff` for `docs/ai/` and `server/` was empty. `.prettierignore` (committed in `6f46c99`) lists only `docs/ai/M1-verification.md`.
- Node must be **26.15.1** (`crypto.randomUUIDv7` needs 26.1+). Windows notes from this session: `fnm exec ... npm` fails to spawn (`npm` is a `.cmd`); prefix the shell `PATH` with `...\fnm\node-versions\v26.15.1\installation` instead. `npm run test:reset` (`prisma migrate reset`) is refused by Prisma from an agent session unless the owner consents in their own words, so the owner runs it.
- Test database: tests only run against a database named `formline_test` on a loopback host (`TEST_DATABASE_URL`). `formline_test` permanently holds `FormSlug` rows (a database trigger blocks deleting them).
- Lessons already learned (do not rediscover): inside an open transaction PostgreSQL freezes `pg_stat_activity` at the first read, so the harness calls `pg_stat_clear_snapshot()` before every poll. The `pg` driver reads `TIMESTAMP(3)` columns in the machine's local zone, so tests select `submittedAt AT TIME ZONE 'UTC'`. The lock-timeout error from Prisma 7.10.1 is a P2010 whose `meta.driverAdapterError.cause.code` is the SQLSTATE.

## 1. Code and test findings (nothing applied yet)

| #   | Finding                                                                                                                                               | Source                    | Verdict from the checkout                                                                                                                                                                                                                                                                                                   | Action                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| C1  | `raceBlockedSeeds`: if the `ROLLBACK` query itself throws, `Promise.allSettled(runs)` is skipped and the seeds may still run while clients disconnect | ChatGPT 2; Claude point 5 | **Valid, minor.** `seed-fresh-db.test.ts`, `finally` block of `raceBlockedSeeds`: `await side.query("ROLLBACK"); await Promise.allSettled(runs);` run in sequence                                                                                                                                                           | Nest it: `try { await side.query("ROLLBACK") } finally { await Promise.allSettled(runs) }` |
| C2  | `waitForSeedLockWait` changed from `(side, timeoutMs)` to `(side, waiters, timeoutMs)`; an old caller passing a timeout second would break            | ChatGPT 2 and 3           | **Checked, no problem.** All 9 call sites: `seed-locking.test.ts` lines 121, 134, 151, 169, 182, 193, 228 pass only `probe`; line 281 passes `(probe, 2)` (a waiter count); `seed-fresh-db.test.ts` line 46 passes `(side, 2)`. No caller passes a timeout                                                                  | None. Command to re-check in section 4                                                     |
| C3  | `(failure as SeedStaleStateError).cause` casts might fail lint                                                                                        | Claude 3                  | **Already clear.** `npm run lint` exited 0 on this code (agent run, 2026-12-20)                                                                                                                                                                                                                                             | Re-run lint (section 4)                                                                    |
| C4  | The new timeout message prints 80 characters of every connection's query                                                                              | Claude 4                  | Real but harmless: test database only, truncated, only on failure                                                                                                                                                                                                                                                           | Optional. No action recommended                                                            |
| C5  | `[1, 2]` attempts might be `[1, 1]` on a faster CI machine                                                                                            | Claude gap 2              | **Cannot happen, by construction.** The lock is released only after two seeds are seen blocked at their first `INSERT`. A seed reaches that `INSERT` only after its pre-transaction read of the demo user. So both read "no demo user" before either can finish, and the second to get the locks must redo (`attempts = 2`) | None. The first CI run is still the check                                                  |

## 2. Documentation findings (nothing applied yet)

| #   | Finding                                                                                                     | Source                  | Verdict                                                                                                                                                                                                                                                                                                                          | Action                                                                                                                                                                                                                                                                                                                                                           |
| --- | ----------------------------------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Plan section 4.7 still describes the old concurrency tests                                                  | ChatGPT 3, major        | **Valid.** `M1-module-2-plan.md` line 263 (`Concurrent first run ... two PrismaClients call runSeed together`), line 264 (`Concurrent recreate ... two concurrent runSeed`), line 278 (`two concurrent first-ever seeds both succeed (insert order is fixed, so no deadlock)`) contradict the post-implementation notes          | Rewrite the three descriptions: side client holds the `beta-waitlist` slug lock; both seeds start; two blocked seed connections observed; release; first run expects attempts `[1, 2]`, recreate expects `[1, 1]`; the fresh-database test holds `SHARE ROW EXCLUSIVE` on the empty `FormSlug` table instead, expects `[1, 2]`, then checks UUIDv7 ids and reuse |
| D2  | Line 249 says the test polls `pg_stat_activity` "never a fixed sleep" and omits the snapshot refresh        | ChatGPT 3               | **Valid.** Suggested wording: the test polls `pg_stat_activity` for the seed application's lock wait, clearing the statistics snapshot with `pg_stat_clear_snapshot()` before each poll because the side client keeps its lock-holding transaction open; it has a timeout and uses observed database activity, not a fixed sleep | Replace line 249 text                                                                                                                                                                                                                                                                                                                                            |
| D3  | Demo-name entry says "Decision recorded: creation-only" and "The owner has not objected"                    | ChatGPT 3; Claude       | **Valid wording problem.** It is current behavior plus a reviewer recommendation, not an owner decision                                                                                                                                                                                                                          | Reword to "Current behavior; owner confirmation pending", with the recommendation. Update when the owner answers (section 3)                                                                                                                                                                                                                                     |
| D4  | Plan says the fresh-test seeds are "always settled"                                                         | ChatGPT 3               | Becomes true after C1                                                                                                                                                                                                                                                                                                            | Apply together with C1                                                                                                                                                                                                                                                                                                                                           |
| D5  | Verification rows still say "Owner `npm test` run" for results that came from agent re-runs                 | Claude gap 4            | **Partly valid.** The Status line explains the split, but cells such as Seed field keys, Seed lock timeout, Concurrent first run, Concurrent seed recreate, Seed isolation and Demo session revoke now describe behavior the agent's later runs checked                                                                          | Change those evidence cells to name both: "`npm test`: owner run (116 tests, before the review fixes); agent re-runs after the fixes (120, then 123 tests)"                                                                                                                                                                                                      |
| D6  | The plan diff re-pads every table and re-indents a list item                                                | Claude gap 5; ChatGPT 3 | **Already in history, not in the current diff.** The padding was committed in `34179f0` (392 lines changed: 200 insertions, 192 deletions). Prettier output is stable now, so later edits to the plan will be small                                                                                                              | Nothing to revert. Optionally check the list item (command in section 4). Decide in section 3 whether to add the plan to `.prettierignore`                                                                                                                                                                                                                       |
| D7  | Claims such as "123 passed, 1 skipped", "42 tests x 3", "3 fresh runs", "exit codes seen" are "Cursor says" | Claude                  | True until the owner runs the commands or pastes the outputs                                                                                                                                                                                                                                                                     | Section 4                                                                                                                                                                                                                                                                                                                                                        |

## 3. Owner decisions needed

1. **Demo user `name`: creation-only on reseed?** Both reviewers and the agent recommend yes. Behavior today: the name is set on creation and kept on reseed; tests assert both. Answer "yes" or "restore on every reseed".
2. **Authorization deviation.** The owner said to implement Module 2 without naming a commit hash. Work started from `c75c0f7`, the revision 7 commit (it appears in the plan file's git log). Does the owner accept this so the plan can record it?
3. **`.prettierignore`.** It is outside the original slice. Keep it (as committed in `6f46c99`), extend it to the plan file, or revert it.

## 4. Commands for the owner to run (none of these were run for this document)

Working directory `server/` unless stated. Node must be 26.15.1.

### Priority 1: local verification, essential

```powershell
fnm use 26.15.1
node -v
npm run typecheck
npm run lint; Write-Output "lint exit: $LASTEXITCODE"
npm test
npm run build
```

Expected from the agent's runs: lint exit 0; `npm test` 12 files passed, 1 skipped, 123 tests passed, 1 skipped.

### Priority 2: call sites and plan list item, read-only

```powershell
rg -n "waitForSeedLockWait\(" src
git show 34179f0 -- ..\docs\ai\M1-module-2-plan.md | rg -n "^[-+]\s{0,8}6\."
git status --short
git log --oneline -6
```

The first should list only `(probe)`, `(probe, 2)` and `(side, 2)` calls (finding C2).

### Priority 3: fresh-database evidence

Option A, the real `formline_test`. Only the owner can run the reset:

```powershell
npm run test:reset
$env:FORMLINE_FRESH_DB_TEST = "1"
npx vitest run src/seed/seed-fresh-db.test.ts
Remove-Item Env:FORMLINE_FRESH_DB_TEST
npm test
```

Option B, a throwaway empty database that leaves `formline_test` alone (what the agent used):

```powershell
docker rm -f formline-fresh 2>$null
docker run -d --name formline-fresh -e POSTGRES_PASSWORD=fresh -e POSTGRES_USER=formline -e POSTGRES_DB=formline_test -p 127.0.0.1:55432:5432 postgres:16
Start-Sleep -Seconds 15
$url = "postgresql://formline:fresh@localhost:55432/formline_test"
$env:DATABASE_URL = $url; $env:TEST_DATABASE_URL = $url
npx prisma migrate deploy
$env:FORMLINE_FRESH_DB_TEST = "1"
npx vitest run src/seed/seed-fresh-db.test.ts
Remove-Item Env:FORMLINE_FRESH_DB_TEST
npm test
Remove-Item Env:DATABASE_URL, Env:TEST_DATABASE_URL
docker rm -f formline-fresh
```

For each extra run, repeat from `docker rm -f` to the final `docker rm -f formline-fresh`: the fresh test needs a newly created database every time.

### Priority 4: repeat the concurrency tests for stability (optional)

```powershell
1..3 | ForEach-Object { npx vitest run src/seed/seed.test.ts src/seed/seed-locking.test.ts src/seed/seed-rollback.test.ts }
```

Expected: 42 tests passed each time.

### Priority 5: the CI report guard, both outcomes (optional)

The guard is the `node -e` script in `.github/workflows/ci.yml`, step `Seed test on a fresh database`. A clean pass and a skipped run are the two cases worth seeing:

```powershell
npx vitest run src/password.test.ts --reporter=json --outputFile="$env:TEMP\clean.json"
npx vitest run src/seed/seed-fresh-db.test.ts --reporter=json --outputFile="$env:TEMP\skipped.json"
```

The second run has no `FORMLINE_FRESH_DB_TEST`, so its report must show pending tests and the guard must exit 1. Feed each file to the guard by saving the script text (everything between `node -e '` and `' "$report"`) to a `.js` file, changing `process.argv[1]` to `process.argv[2]`, and running `node guard.js <report>`.

### After the pull request exists: record the CI evidence

```powershell
gh pr checks --watch
gh run list --limit 5
gh run view <run-id> --log | rg "numPassedTests|Fresh-database"
```

Record the run id and the printed counts (`success`, `numTotalTests`, `numPassedTests` and the zero counts) in the "Fresh database slug creation", "Demo reserved slugs" and "Slug id UUIDv7" rows of `M1-verification.md`. If the step shows attempts other than `[1, 2]` or fails, send the log to the reviewers.

## 5. What is still not accepted

- **CI run of the new `Seed test on a fresh database` step:** not run yet. Module 2 is not accepted until it is green and its run id is recorded.
- **Client commands** (typecheck, lint, test, build): not run locally; only CI covers them.
- **Prisma 30 s transaction timeout against stacked lock waits:** unverified, recorded in the plan as accepted.
- **Module 1 `form-slug.test.ts`:** adds about 9 permanent `FormSlug` rows per run. Recorded as open and separate.
- **Reviewer suggestions about commit order or commit steps:** not followed, per `git-readonly.mdc`.

## 6. Proposed next batch when the owner says go

1. C1 (nested `finally`) and D4.
2. D1 and D2 (plan section 4.7 rewrite), D3 (demo-name wording, after the owner answers), plus the authorization note once the owner answers item 2.
3. D5 (runner attribution in the verification rows).
4. Optional: add the plan to `.prettierignore` (the owner's answer to item 3).

## 7. Before the squash merge

Delete `docs/ai/TEMP-module-2-review-handoff.md` in the last commit on the branch (the owner does this), and check `git ls-files docs/ai | rg TEMP` returns nothing.
