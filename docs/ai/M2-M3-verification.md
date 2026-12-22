# M2-M3 verification

Plan: [`M2-M3-plan.md`](M2-M3-plan.md) (draft 4). Branch: `feat/m2-m3-forms-and-responses`.
Slices A (forms API), B (builder, dashboard, public form UI), C (public API, responses, CSV), D (responses UI).

Only results actually observed are recorded here.

## Observed results

| Check | Where | Result |
| --- | --- | --- |
| `npx tsc --noEmit` | `server/` | exit 0, no errors |
| `npx eslint . --max-warnings=0` | `server/` | exit 0 |
| `npx vitest run` | `server/` | 35 files passed, 1 skipped; 465 tests passed, 1 skipped |
| `npx eslint src --max-warnings=0` | `client/` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit` | `client/` | no errors printed |
| `npx tsc -p tsconfig.spec.json --noEmit` | `client/` | no errors printed |
| `npx ng test --watch=false` | `client/` | 16 files, 190 tests passed |
| `npx ng build` (production) | `client/` | succeeded; initial total 342.40 kB raw, 88.01 kB transfer |
| `npx ng build --configuration development` | `client/` | succeeded |


Server tests run against the `formline_test` database through supertest. They cover:
forms CRUD, ownership (404 for missing and for another user's form), canonical protection
(403 only after ownership), slug generation and retry, `409 FORM_CONFLICT`, publish checks
(including the 1,502,164-byte size pin), public GET and submit, rate limits, answer
validation, response columns, pagination, and CSV (BOM, CRLF, formula neutralization).

## Review round (external reviews, each claim checked against the code)

Fixed, each with a regression test except where noted below: builder header follows the last saved status; Publish and
Unpublish do nothing while the queue is halted; publish problems stay on screen and follow the
edits; draft blank-title heading; server 400 reasons shown; leave guard and `beforeunload`;
route parameter changes build a fresh page; stale server field messages; unknown-field submit
errors; number input text; inputs disabled while submitting; U+0000 and lone surrogates refused
(forms and public answers); slug retry matches `FormSlug_slug_key` only; update checks run after
ownership, canonical and conflict; ESLint covers `./api-error.js`; responses read from one
REPEATABLE READ snapshot (test fails under READ COMMITTED); unique response headers; lock tests
now fail unless the intended statement is blocked; public GET reads in one snapshot; raw
`__proto__` answer key refused; `duplicateTitle` no longer cuts an emoji; a refused publish returns the
editor to a draft so other edits still save; an invalid edit that has not reached its autosave, and
a deleted form (`gone`), now trigger the leave warning; the ESLint boundary rules are pinned by
`eslint-boundaries.test.ts`; the largest checkbox form (34 fields, every option picked) is accepted
and one field more is refused at publish.

No regression test: the public GET snapshot (a `REPEATABLE READ` transaction around Prisma's two
reads; the second read cannot be gated from a test). Not claimed as tested.

The update-order test shows a missing or foreign form gets 404 whatever its publish or duplicate-id
problems. Body shape errors (strict schema, wrong types) are still a 400 before the ownership check.

Checked and not a defect: the client does not filter field issue codes (`readApiFailure` keeps any
code; `api-types.spec.ts`). `FIELD_ISSUE_CODES` is the M1 auth contract list only.

Open and awaiting owner decisions: see the final report of the review round.

## Review round 4 (owner decisions, implemented and tested)

| Decision | What changed | Tests |
| --- | --- | --- |
| CSV export cap | The export is built line by line inside one REPEATABLE READ transaction (60 s timeout). Its UTF-8 size is counted as it grows, reading stops at 25 MiB, and the route answers `413 EXPORT_TOO_LARGE` before any header. No HTTP streaming. Batches are bounded by stored bytes (see review round 5). The Export CSV button fetches a blob so the refusal is shown as a message. | `responses.api.test.ts`: exactly the limit passes and limit minus 1 is refused (envelope checked, no file), bytes not characters, 404 still first, 1,101 rows across three batches in newest-first order. Client: download name, 413 message, generic failure, button disabled while running. |
| Session ended while autosaving | `FormsApi.save` sets `SKIP_SIGNED_OUT_REDIRECT`, so only builder saves skip the redirect. A `401` gives the `session-expired` state: edits kept, queue halted, Publish disabled, leave warning on. Try again calls `/api/auth/me` first, then saves; it says "still signed out" or "cannot reach the server" otherwise. | `builder.page.spec.ts` (six tests, with the real interceptor): no redirect, user not cleared and nothing sent after the 401; leave guard; recheck while signed out; recheck while unreachable; recheck then save with the kept title; and a 401 on another request still signs out and redirects. |
| Column identity `(fieldId, label, type)` | `columns.ts`, `buildRow` and the historical-pairs SQL (`DISTINCT ON` includes `type`). | `columns.test.ts` and an API test: an older text answer stays in its own column (`Age (2)`) after the field became a NUMBER, in the table and the CSV. |
| Unsafe integers | Server `answer-validation.ts` and client `answer-checks.ts` reject a whole number that is not a safe integer; fractions are unchanged. | Both sides: 2^53-1 and -(2^53-1) accepted, 2^53, -(2^53) - 1, 2^60, `1e21`, `Number.MAX_VALUE` refused, fractions kept. |
| Draft note on Copy Link | After copying a draft's link the dashboard card and the Responses empty state show "This form is a draft. Its public link will work after you publish it." (kept 6 s on the dashboard, 2 s "Copied" for a published form). | Dashboard: note on that card only, none for a published form, timings. Responses page: note for a draft only. |
| CSV neutralization | A `'` prefix when the first character after a leading BOM, white space or control characters is `=`, `+`, `-` or `@`; a leading tab, CR or LF is still prefixed; numbers stay numeric; `;` gets no prefix but a field with one is quoted. | `csv.test.ts` (spaces, NBSP, BOM, control, tab/CR/LF, numeric, semicolon quoting) and an API test of the exported file. |
| Registration name | `registerSchema.name` also uses `isStorableText`: NUL and lone surrogates give `400 VALIDATION_FAILED` with `FIELD_INVALID` on `name`. | `auth.test.ts`: NUL, lone high and low surrogate refused and nothing created; an emoji name is stored unchanged. |

`SPEC.md` was edited narrowly for the draft note, `413 EXPORT_TOO_LARGE`, the CSV contract, the column identity, the number rule and the session-ended builder behavior. The plan records the 25 MiB cap and the scope of the P2 guarantee (the largest valid submission produced by a browser's normal `JSON.stringify`, not a hand-crafted body).

## Review round 5 (external review of round 4, each claim checked against the code)

| Finding | Verdict | What changed | Tests |
| --- | --- | --- | --- |
| F-72 batches bounded by rows, not memory | Confirmed: a row can hold about 2 MiB of answers plus a snapshot of up to about 1.5 MiB, so 500 rows could be over a gigabyte. The output was also held twice (parts, then the joined string). | A light query returns each row's id and stored size (`octet_length` of `answers` and `fieldsSnapshot`), 500 at a time; `packBySize` groups the ids into at most 4 MiB (a larger row goes alone); a group is loaded only when the consumer asks for it. The output is kept once as UTF-8 chunks and written chunk by chunk with `Content-Length`, with no joined copy. | `batching.test.ts` (pure); `responses-export.api.test.ts`: batch sizes follow the byte budget, a row over the budget goes alone, the row cap still applies, order is kept across size pages, and a refused export performs 2 row reads instead of 5. |
| F-73 recheck saves after the page was left | Confirmed | The page records its own destruction; a session check that returns afterwards (or after the state moved on) does nothing. | `builder.page.spec.ts`: hold `/api/auth/me`, destroy the page, answer: no `PUT`. Fails without the check. |
| F-74 recheck ignores which account | Confirmed gap (not a cross-account write: ownership checks would answer 404) | `verifySession` returns the user; the builder compares it with the signed-in user of this tab and, if it differs, keeps the edits, sends nothing and says so. | `builder.page.spec.ts`: another user from `/api/auth/me`. Fails without the check. |
| F-75 blob URL revoked at once | Plausible browser risk, not provable in a unit test | The anchor is attached to the page for the click and removed; the URL is revoked 30 s later. | Unit test: revoke is not called right after the click, and is called when the deferred callback runs. **The real download is not verified in a browser.** |
| F-76 export snapshot test | Confirmed: the old gated test covered `page()` only | New test pauses between batches, renames the field, adds a newer and an older response, and checks the export saw the original 5 rows and `total`. | Fails when the isolation level is changed to READ COMMITTED (checked, then restored). The first version of this test did not fail under READ COMMITTED because a new response is newer than the cursor; it was strengthened with the older row. |
| F-78 SPEC narrower than the code | Confirmed | SPEC now says a leading tab, CR or LF is always prefixed. | none (wording) |
| F-77 unsafe-number message | Confirmed (a safe-looking number was told "Enter a number."). Wording approved by the owner. | A whole number that fails `Number.isSafeInteger` shows "This whole number is too large. Enter a smaller whole number."; text that is not a finite number keeps "Enter a number." (client only; the server code is `FIELD_INVALID` either way). | `answer-checks.spec.ts`: typed and numeric unsafe values get the new message; `twelve`, `1,5`, `12abc`, `Infinity`, `NaN`, `1e999` keep the old one. |

Expected peak memory per export, an estimate and not measured: one parsed batch (up to about 4 MiB of JSON text, so roughly 10 to 20 MiB as objects; a single row can be about 3.5 MiB of text) plus the output so far (at most 25 MiB), about 50 MiB worst case. Concurrent exports add up, each holds a database connection for up to 60 seconds, and there is no per-user limit on them.
## Not verified

- Per-IP rate limits behind Render's proxy (L12): only tested with the in-memory limiter locally.
- Docker image build and a manual end-to-end walk through the browser: not run.
- Idempotent submit is not claimed (P15): a retried POST can create a second response.
- A 429 on a large public body may reset the connection because the body is not read first.
- CSV is built in memory up to the 25 MiB cap; a form past the cap cannot be exported at all (no streaming). The column query still scans every stored snapshot before the cap is checked.
- Opening the CSV in Excel, LibreOffice or Google Sheets: not tried. The formula and semicolon handling is tested on the file text only.
- Session-ended state: tested with the Angular test harness only, not with a real expired cookie in a browser.
- The CSV download button: the browser download itself (file name, blob URL lifetime) was not tried in a real browser.
- Open, low risk, not addressed in this round: a duplicate-title read race, the policy for malformed history in stored snapshots, email parity, no per-user form cap, the stale status table in `README.md`, the Render proxy IP for the rate limiter, and a real-browser check of the leave warning.
- Visual design of the builder, dashboard, public form and responses pages: not reviewed in a browser.

## Copy awaiting owner confirmation

"This form is not available.", the session-ended message and its notes ("You are still signed out.", "Cannot reach the server. Try again in a moment.", "This whole number is too large. Enter a smaller whole number." (approved), "A different account is signed in now. Sign in with the account that owns this form, then try again."), "This form has too many responses to export as one file." (the server message reused on the Responses page), the builder status and error messages, the UTC date format,
block hints, a choice block starting with one empty option, and the "Required" and
"Thank-you message" labels.
