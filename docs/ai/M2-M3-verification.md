# M2-M3 verification

Plan: [`M2-M3-plan.md`](M2-M3-plan.md) (draft 4). Branch: `feat/m2-m3-forms-and-responses`.
Slices A (forms API), B (builder, dashboard, public form UI), C (public API, responses, CSV), D (responses UI).

Only results actually observed are recorded here.

## Observed results

| Check | Where | Result |
| --- | --- | --- |
| `npx tsc --noEmit` | `server/` | exit 0, no errors |
| `npx eslint . --max-warnings=0` | `server/` | exit 0 |
| `npx vitest run` | `server/` | 32 files passed, 1 skipped; 430 tests passed, 1 skipped |
| `npx eslint src --max-warnings=0` | `client/` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit` | `client/` | no errors printed |
| `npx ng test --watch=false` | `client/` | 15 files, 161 tests passed |
| `npx ng build` (production) | `client/` | succeeded; initial total 336.68 kB raw, 86.83 kB transfer |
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

## Not verified

- Per-IP rate limits behind Render's proxy (L12): only tested with the in-memory limiter locally.
- Docker image build and a manual end-to-end walk through the browser: not run.
- Idempotent submit is not claimed (P15): a retried POST can create a second response.
- A 429 on a large public body may reset the connection because the body is not read first.
- CSV is built in memory; very large exports are not streamed.
- Visual design of the builder, dashboard, public form and responses pages: not reviewed in a browser.

## Copy awaiting owner confirmation

"This form is not available.", the builder status and error messages, the UTC date format,
block hints, a choice block starting with one empty option, and the "Required" and
"Thank-you message" labels.
