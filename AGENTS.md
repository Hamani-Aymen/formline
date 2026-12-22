# Agent rules

These rules apply to every coding agent working in this repository.

## Cursor rules

Always-on process rules live in [`.cursor/rules/`](.cursor/rules/):

- [`no-assumptions.mdc`](.cursor/rules/no-assumptions.mdc)
- [`git-readonly.mdc`](.cursor/rules/git-readonly.mdc)
- [`manual-terminal-execution.mdc`](.cursor/rules/manual-terminal-execution.mdc)
- [`llm-review-evidence.mdc`](.cursor/rules/llm-review-evidence.mdc)
- [`task-scoped-agent-exploration.mdc`](.cursor/rules/task-scoped-agent-exploration.mdc)
- [`adr-immutability.mdc`](.cursor/rules/adr-immutability.mdc)
- [`branch-workflow.mdc`](.cursor/rules/branch-workflow.mdc)

## Authority

When sources disagree, stop and ask the owner. Do not invent a default.

1. Explicit owner decisions and authorization
2. Approved [SPEC.md](SPEC.md)
3. Approved [PRINCIPLES.md](PRINCIPLES.md)
4. This file
5. [`.cursor/rules/`](.cursor/rules/) as tool-specific enforcement of the rules above. Cursor rules never override owner authorization, `SPEC.md`, or `PRINCIPLES.md`.
6. The current task instructions, subject to every higher authority
7. Agent or external-review recommendations

Chat, memory, and other models are input. Code, tests, and locked docs decide.

## Gates

- Docs first. Then docs OK. Then implementation OK for one slice.
- Docs OK is not code OK.
- Work one authorized slice at a time. No “while you’re here.”
- Classify every change as trivial, minor, or non-trivial. When in doubt, non-trivial.
- Non-trivial work needs an approved doc plan before `src/` or application scaffolding.
- Follow [docs/ai/DOCS-FIRST-WORKFLOW.md](docs/ai/DOCS-FIRST-WORKFLOW.md).

## Implementation

- TypeScript `strict: true` and `noUncheckedIndexedAccess: true`. No `any`. No suppressed errors.
- Validate every API payload with Zod.
- Enforce user ownership on every protected form and response route. A missing resource and another user's resource both return `404`. Those two cases must be indistinguishable to the caller. Other authorization failures on an owned resource keep their explicitly defined status and error code.
- Follow engineering best practices without overengineering. Before implementing a non-trivial feature, propose its module layout and dependency direction for owner review. Keep HTTP handling, application rules and persistence responsibilities separate where the feature has meaningful business logic or transactional behavior. Prefer the simplest structure that preserves those boundaries. Do not add generic abstractions, extra layers or infrastructure without a concrete requirement. Encode important architecture boundaries in automated checks.
- Keep the UI minimal, fast, and Tally-inspired: white canvas, crisp typography, generous whitespace, subtle borders, zero clutter.
- Work one milestone at a time.
- Do not claim typecheck, build, or tests passed unless that run was actually seen.

## Git (read-only for agents)

Work lands through feature branches and pull requests. `main` and `develop` are protected. See [`.cursor/rules/branch-workflow.mdc`](.cursor/rules/branch-workflow.mdc).

Agents never run mutating git: `add`, `commit`, `push`, `merge`, `rebase`, `checkout -b`, `reset`, `restore`, `stash`, `clean`, `tag`, `pull`, force-push, or amend. Agents never open, approve, or merge pull requests.

Do not invent commit recipes unless the owner's current message explicitly asks for commit help.

## Owner-only actions

Agents must not run these automatically:

- `git commit`, `git push`, merge, or deploy
- Terminal tests, builds, installs, or migrations unless the owner explicitly asks to execute a specific command
- Production database migrations
- Irreversible data changes

Present diffs for owner review. The owner runs tests, commits, merges, and deploys.

## Public repository

This repository is public.

- No secrets, tokens, or real `.env` values in git
- `.env.example` contains placeholders only
- Demo credentials in [SPEC.md](SPEC.md) are public sandbox credentials
- Keep product-facing documentation focused on the product's purpose, scope, and behavior

## Current authorization

Work lands through feature branches and pull requests into `develop`, then `main`. Milestone 1 is complete. Milestones 2 and 3 are planned in `docs/ai/M2-M3-plan.md`; each slice (A to D) needs separate owner approval before implementation.
