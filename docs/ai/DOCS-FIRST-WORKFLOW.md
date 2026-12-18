# Docs-first workflow

Docs drive design. Code implements approved documentation.

## Step 0 gate

No application scaffolding or `src/` edits until the owner approves the doc plan for that slice. Trivial doc-only fixes may be waived by the owner.

Docs OK is not code OK. Implementation needs a separate authorization for one slice.

## Classification

| Class       | Gate                                                          | Verification doc |
| ----------- | ------------------------------------------------------------- | ---------------- |
| Trivial     | Owner may waive Step 0                                        | Not required     |
| Minor       | Read docs; update affected sections only                      | Optional         |
| Non-trivial | Full Step 0; no implementation until the doc plan is approved | Required         |

**Non-trivial examples:** new endpoint, new dependency, new metric family, cross-cutting pattern, deploy, security, or migration touch.

**Minor examples:** optional field on an existing DTO; bug fix where docs already describe correct behavior.

**Trivial examples:** doc typo; broken markdown link.

When in doubt, classify as non-trivial.

## Escalate on conflict

If acceptance criteria contradict docs, criteria are ambiguous, or existing code conflicts with docs: stop, summarize, and wait for the owner. Do not backfill docs to justify code without disclosure.

## Agent outputs for minor and non-trivial work

- Doc delta summary
- Learning resources
- Plain-language explanation of what, why, and alternatives rejected

## Retroactive alignment

When code predates this policy: disclosure banner in the verification doc; owner approval required. This is not the default workflow.
