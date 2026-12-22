# ADR-000: Architecture Decision Record Template

> **Status**: Template
> **Category**: Process

---

## What is an ADR?

An Architecture Decision Record (ADR) is a short document that captures an important architectural decision, including the **context** that led to it, the **decision** itself, and the **consequences** of making it.

### When to write an ADR

Write an ADR for any decision that:

- Is hard to reverse
- Involves significant trade-offs
- Future engineers would likely question
- Was controversial or required significant discussion

### ADR Lifecycle

```
PROPOSED → ACCEPTED → DEPRECATED / SUPERSEDED
```

- **Proposed**: Draft, under discussion
- **Accepted**: Decision taken, in force
- **Deprecated**: Decision is no longer recommended but not yet replaced
- **Superseded**: Replaced by a newer ADR (link to the new one)

### Immutability

**Commit is for review diffs, not freeze.** Numbered ADRs may be edited after commit while still on the feature branch / before the landing PR.

**PR (merge) is the freeze.** An ADR freezes when the first merged pull request that contains that ADR file lands. After that, treat it as a historical record: do not rewrite Decision / Context / Consequences / Status in place. A commit or push to `main` without a merged pull request does not freeze an ADR.

When a **frozen** decision changes:

1. Write a **new** ADR that **supersedes** (or partially supersedes) the old one.
2. Update living docs to cite the new ADR.
3. Leave the frozen ADR file untouched.

This template (ADR-000) is process documentation and may be updated. Cursor rule: [`.cursor/rules/adr-immutability.mdc`](../../.cursor/rules/adr-immutability.mdc).

**Convention only:** no CI gate currently fails the build for ADR edits; follow by process.

---

## ADR Template

Copy this template for every new ADR.

---

# ADR-NNN: [Short Title]

**Date**: YYYY-MM-DD
**Status**: Proposed | Accepted | Deprecated | Superseded by ADR-NNN
**Deciders**: [Who was involved in the decision]
**Context size**: [Small | Medium | Large impact]

---

## Context

<!-- What is the situation that led to this decision?
     What problem are we solving? What constraints exist?
     Write this as if explaining to a new team member who has no prior knowledge. -->

---

## Decision

<!-- What did we decide to do?
     State the decision clearly and unambiguously.
     "We will use X" not "We considered X". -->

---

## Alternatives Considered

<!-- What else could we have done? Why didn't we? -->

| Alternative | Why Rejected |
| ----------- | ------------ |
| Option A    | Reason       |
| Option B    | Reason       |

---

## Consequences

### Positive

<!-- What becomes easier or better as a result of this decision? -->

### Negative

<!-- What becomes harder or worse? What technical debt is accepted? -->

### Risks

<!-- What could go wrong? How do we mitigate it? -->

---

## References

<!-- Links to relevant documents, discussions, articles -->
