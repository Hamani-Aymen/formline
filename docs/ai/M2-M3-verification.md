# M2-M3 verification

Plan: [`M2-M3-plan.md`](M2-M3-plan.md) (draft 4). Branch: `feat/m2-m3-forms-and-responses`.
Slices A (forms API), B (builder, dashboard, public form UI), C (public API, responses, CSV), D (responses UI).

Only results actually observed are recorded here.

## Observed results

| Check | Where | Result |
| --- | --- | --- |
| `npx tsc --noEmit` | `server/` | exit 0, no errors |
| `npx eslint . --max-warnings=0` | `server/` | exit 0 |
| `npx vitest run` | `server/` | 33 files passed, 1 skipped; 457 tests passed, 1 skipped |
| `npx eslint src --max-warnings=0` | `client/` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit` | `client/` | no errors printed |
| `npx tsc -p tsconfig.spec.json --noEmit` | `client/` | no errors printed |
| `npx ng test --watch=false` | `client/` | 16 files, 187 tests passed |
| `npx ng build` (production) | `client/` | succeeded; initial total 341.98 kB raw, 87.88 kB transfer |

`npx ng build --configuration development` was run in an earlier round and not re-run after the review-round-4 changes.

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
| CSV export cap | The export is built line by line from 500-row batches in one REPEATABLE READ transaction (60 s timeout). Its UTF-8 size is counted as it grows, reading stops at 25 MiB, and the route answers `413 EXPORT_TOO_LARGE` before any header. No HTTP streaming. The Export CSV button fetches a blob so the refusal is shown as a message. | `responses.api.test.ts`: exactly the limit passes and limit minus 1 is refused (envelope checked, no file), bytes not characters, 404 still first, 1,101 rows across three batches in newest-first order. Client: download name, 413 message, generic failure, button disabled while running. |
| Session ended while autosaving | `FormsApi.save` sets `SKIP_SIGNED_OUT_REDIRECT`, so only builder saves skip the redirect. A `401` gives the `session-expired` state: edits kept, queue halted, Publish disabled, leave warning on. Try again calls `/api/auth/me` first, then saves; it says "still signed out" or "cannot reach the server" otherwise. | `builder.page.spec.ts` (six tests, with the real interceptor): no redirect, user not cleared and nothing sent after the 401; leave guard; recheck while signed out; recheck while unreachable; recheck then save with the kept title; and a 401 on another request still signs out and redirects. |
| Column identity `(fieldId, label, type)` | `columns.ts`, `buildRow` and the historical-pairs SQL (`DISTINCT ON` includes `type`). | `columns.test.ts` and an API test: an older text answer stays in its own column (`Age (2)`) after the field became a NUMBER, in the table and the CSV. |
| Unsafe integers | Server `answer-validation.ts` and client `answer-checks.ts` reject a whole number that is not a safe integer; fractions are unchanged. | Both sides: 2^53-1 and -(2^53-1) accepted, 2^53, -(2^53) - 1, 2^60, `1e21`, `Number.MAX_VALUE` refused, fractions kept. |
| Draft note on Copy Link | After copying a draft's link the dashboard card and the Responses empty state show "This form is a draft. Its public link will work after you publish it." (kept 6 s on the dashboard, 2 s "Copied" for a published form). | Dashboard: note on that card only, none for a published form, timings. Responses page: note for a draft only. |
| CSV neutralization | A `'` prefix when the first character after a leading BOM, white space or control characters is `=`, `+`, `-` or `@`; a leading tab, CR or LF is still prefixed; numbers stay numeric; `;` gets no prefix but a field with one is quoted. | `csv.test.ts` (spaces, NBSP, BOM, control, tab/CR/LF, numeric, semicolon quoting) and an API test of the exported file. |
| Registration name | `registerSchema.name` also uses `isStorableText`: NUL and lone surrogates give `400 VALIDATION_FAILED` with `FIELD_INVALID` on `name`. | `auth.test.ts`: NUL, lone high and low surrogate refused and nothing created; an emoji name is stored unchanged. |

`SPEC.md` was edited narrowly for the draft note, `413 EXPORT_TOO_LARGE`, the CSV contract, the column identity, the number rule and the session-ended builder behavior. The plan records the 25 MiB cap and the scope of the P2 guarantee (the largest valid submission produced by a browser's normal `JSON.stringify`, not a hand-crafted body).

## Not verified

- Per-IP rate limits behind Render's proxy (L12): only tested with the in-memory limiter locally.
- Docker image build and a manual end-to-end walk through the browser: not run.
- Idempotent submit is not claimed (P15): a retried POST can create a second response.
- A 429 on a large public body may reset the connection because the body is not read first.
- CSV is built in memory up to the 25 MiB cap; a form past the cap cannot be exported at all (no streaming). The column query still scans every stored snapshot before the cap is checked.
- Opening the CSV in Excel, LibreOffice or Google Sheets: not tried. The formula and semicolon handling is tested on the file text only.
- Session-ended state: tested with the Angular test harness only, not with a real expired cookie in a browser. A different account signed in on another tab is not detected; the retry would then save as that account or end as "not found".
- A refused whole number on the public form shows "Enter a number." (existing copy), which does not say the number is too large.
- Open, low risk, not addressed in this round: a duplicate-title read race, the policy for malformed history in stored snapshots, email parity, no per-user form cap, the stale status table in `README.md`, the Render proxy IP for the rate limiter, and a real-browser check of the leave warning.
- Visual design of the builder, dashboard, public form and responses pages: not reviewed in a browser.

## Copy awaiting owner confirmation

"This form is not available.", the session-ended message and its notes ("You are still signed out.", "Cannot reach the server. Try again in a moment."), "This form has too many responses to export as one file." (the server message reused on the Responses page), the builder status and error messages, the UTC date format,
block hints, a choice block starting with one empty option, and the "Required" and
"Thank-you message" labels.
