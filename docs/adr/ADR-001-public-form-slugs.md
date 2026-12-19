# ADR-001: Globally unique public form slugs

**Date**: 2026-12-19
**Status**: Accepted
**Deciders**: Owner
**Context size**: Medium impact

---

## Context

Public forms are addressed only by slug:

- Page: `/f/:slug`
- API: `GET /api/public/forms/:slug` and `POST /api/public/forms/:slug/submissions`

`User` has `email` and `name`. It has no public handle, and `name` is not unique.

An earlier schema note made `Form` unique on `(userId, slug)`. That allows two owners to publish the same slug, so the public routes cannot tell which form to return.

The demo seed uses the readable slugs `product-feedback-survey` and `beta-waitlist`. Those URLs must stay reserved for the demo fixtures.

## Decision

- Keep `/f/:slug` and the slug-only public API.
- Make `Form.slug` globally unique in PostgreSQL.
- If a requested slug is taken, reserved, or retired, assign a short random suffix and retry until the slug is free.
- Reserve `product-feedback-survey` and `beta-waitlist` for the demo seed. Ordinary form creation cannot take those slugs.
- Fix a form slug at creation. Updates do not change it.
- When a form is deleted, retire its slug permanently. An old public URL must not later open a different form.
- Store retired slugs in `RetiredFormSlug` so uniqueness survives hard delete.

Living rules stay in [SPEC.md](../../SPEC.md).

## Alternatives Considered

| Alternative | Why Rejected |
| ----------- | ------------ |
| Unique `(userId, slug)` with `/f/:slug` | Public lookup is ambiguous when two users share a slug |
| Put an owner handle in the public URL | `User` has no unique public handle; this would change the written public contract |
| Public URL uses form `id` | Replaces the readable slug URLs already specified, including the demo seed URLs |
| Reuse a slug after delete | An old shared link could open someone else's form |

## Consequences

### Positive

- One public slug maps to at most one form.
- Demo fixture URLs stay stable.
- Copied public links keep working after title edits.

### Negative

- Two users cannot keep the same readable slug. The later form gets a suffix.
- Deleted slugs stay unavailable.

### Risks

- Concurrent creates can race. Mitigation: PostgreSQL uniqueness plus retry with a new suffix.
- A user could try to occupy a seed slug before the first seed. Mitigation: reserve those two slugs from Milestone 1 onward.

## References

- [SPEC.md](../../SPEC.md) data model, public routes, and seed contract
- [ADR-000_TEMPLATE.md](ADR-000_TEMPLATE.md)
