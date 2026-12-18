# Agent rules

These rules apply to every coding agent working in this repository.

## Authority

When sources disagree, stop and ask the owner. Do not invent a default.

1. Explicit owner decisions and authorization
2. Approved [SPEC.md](SPEC.md)
3. Approved [PRINCIPLES.md](PRINCIPLES.md)
4. This file
5. The current task instructions
6. Agent or external-review recommendations

Chat, memory, and other models are input. Code, tests, and locked docs decide.

## Gates

- Docs first. Then docs OK. Then implementation OK for one slice.
- Docs OK is not code OK.
- Work one authorized slice at a time. No “while you’re here.”
- Classify every change as trivial, minor, or non-trivial. When in doubt, non-trivial.
- Non-trivial work needs an approved doc plan before `src/` or application scaffolding.
- Follow [docs/ai/DOCS-FIRST-WORKFLOW.md](docs/ai/DOCS-FIRST-WORKFLOW.md).

## Implementation

- TypeScript `strict: true`. No `any`. No suppressed errors.
- Validate every API payload with Zod.
- Enforce user ownership on every protected form and response route. Non-owners get `403` or `404`.
- Keep the UI minimal, fast, and Tally-inspired: white canvas, crisp typography, generous whitespace, subtle borders, zero clutter.
- Work one milestone at a time.
- Do not claim typecheck, build, or tests passed unless that run was actually seen.

## Owner-only actions

Agents must not run these automatically:

- `git commit`, `git push`, merge, or deploy
- Production database migrations
- Irreversible data changes

Present diffs for owner review. The owner runs tests, commits, merges, and deploys.

## Public repository

This repository is public.

- No secrets, tokens, or real `.env` values in git
- `.env.example` contains placeholders only
- Demo credentials in [SPEC.md](SPEC.md) are public sandbox credentials
- Session logs, when added, must be sanitized and owner-reviewed before commit
- Keep product docs free of job-application language

## Current authorization

Slice 1 documentation and hygiene files are written. Milestone 1 implementation stays blocked until the owner separately approves it.
