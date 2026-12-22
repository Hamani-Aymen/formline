# M2-M3 verification

Plan: [`M2-M3-plan.md`](M2-M3-plan.md) (draft 4). Branch: `feat/m2-m3-forms-and-responses`.
Slices A (forms API), B (builder, dashboard, public form UI), C (public API, responses, CSV), D (responses UI).

Only results actually observed are recorded here.

## Observed results

| Check | Where | Result |
| --- | --- | --- |
| `npx tsc --noEmit` | `server/` | exit 0, no errors |
| `npx eslint . --max-warnings=0` | `server/` | exit 0 |
| `npx vitest run` | `server/` | 28 files passed, 1 skipped; 384 tests passed, 1 skipped |
| `npx eslint src --max-warnings=0` | `client/` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit` | `client/` | no errors printed |
| `npx ng test --watch=false` | `client/` | 14 files, 145 tests passed |
| `npx ng build` (production) | `client/` | succeeded; initial total 333.53 kB raw, 86.03 kB transfer |
| `npx ng build --configuration development` | `client/` | succeeded |

Server tests run against the `formline_test` database through supertest. They cover:
forms CRUD, ownership (404 for missing and for another user's form), canonical protection
(403 only after ownership), slug generation and retry, `409 FORM_CONFLICT`, publish checks
(including the 1,502,164-byte size pin), public GET and submit, rate limits, answer
validation, response columns, pagination, and CSV (BOM, CRLF, formula neutralization).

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
