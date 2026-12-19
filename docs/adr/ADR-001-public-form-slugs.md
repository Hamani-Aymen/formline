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

A later note used unique `Form.slug` plus unique `RetiredFormSlug.slug`. PostgreSQL unique constraints do not span two tables, so the same slug could exist in both.

A copied `Form.slug` beside `FormSlug.slug` would create two sources of truth.

The demo seed uses the readable slugs `product-feedback-survey` and `beta-waitlist`. Those URLs must stay reserved for the demo fixtures, including after a visitor deletes a canonical demo form.

## Decision

- Keep `/f/:slug` and the slug-only public API.
- Use one `FormSlug` table whose primary key is `slug`. That single key is the only slug identity and uniqueness namespace.
- `Form` has no `slug` column. Public lookup joins `FormSlug.formId` to `Form`.
- `FormSlug.state` is `DEMO_RESERVED`, `ACTIVE`, or `RETIRED`.
- `ACTIVE` requires `formId`. `RETIRED` requires `formId` null. `DEMO_RESERVED` may be linked or unlinked.
- `FormSlug.formId` references `Form` with `ON DELETE RESTRICT`. Deletion updates `FormSlug` first, then deletes the form.
- Create inserts `Form` first, then writes `FormSlug` with that `formId`, in one transaction.
- If a requested slug is taken, reserved, or retired, assign a short random suffix and retry, with a bounded retry count.
- Reserve `product-feedback-survey` and `beta-waitlist` as `DEMO_RESERVED`. Ordinary form creation cannot take those slugs.
- Never retire the two demo reserved slugs. If a canonical demo form is deleted, reseed may recreate that same fixture on the same slug.
- Fix a form slug at creation. Updates do not change it.
- When an ordinary form is deleted, set its `FormSlug` row to `RETIRED`. An old public URL must not later open a different form.
- Every form-deletion path, including a future user-delete cascade, must go through that same `FormSlug` update.

Living rules stay in [SPEC.md](../../SPEC.md).

## Alternatives Considered

| Alternative                                           | Why Rejected                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| Unique `(userId, slug)` with `/f/:slug`               | Public lookup is ambiguous when two users share a slug                            |
| Unique `Form.slug` plus unique `RetiredFormSlug.slug` | Two table constraints do not create one namespace                                 |
| Keep a copied `Form.slug`                             | Two stored copies can drift                                                       |
| Put an owner handle in the public URL                 | `User` has no unique public handle; this would change the written public contract |
| Public URL uses form `id`                             | Replaces the readable slug URLs already specified, including the demo seed URLs   |
| Reuse a slug after delete                             | An old shared link could open someone else's form                                 |
| Retire the two demo reserved slugs on delete          | Reseed could not restore the canonical demo URLs                                  |

## Consequences

### Positive

- One public slug maps to at most one namespace row.
- Demo fixture URLs stay stable across reseed.
- Copied public links keep working after title edits.

### Negative

- Two users cannot keep the same readable slug. The later form gets a suffix.
- Deleted ordinary slugs stay unavailable.
- Public lookup always joins `FormSlug`.

### Risks

- Concurrent creates can race. Mitigation: `FormSlug.slug` primary key plus retry with a new suffix.
- A user could try to occupy a seed slug before the first seed. Mitigation: insert the two `DEMO_RESERVED` rows in Milestone 1, and enforce the reservation on the first create route in Milestone 2.
- A cascade delete could skip retirement. Mitigation: `ON DELETE RESTRICT` plus a required `FormSlug` update before form delete.

## References

- [SPEC.md](../../SPEC.md) data model, public routes, and seed contract
- [ADR-000_TEMPLATE.md](ADR-000_TEMPLATE.md)
