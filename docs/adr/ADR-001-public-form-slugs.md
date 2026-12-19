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

A copied slug string on `Form` beside `FormSlug.slug` would create two sources of truth.

An optional `FormSlug.formId` alone does not guarantee that every form has a slug row.

A later two-way design used both `Form.formSlugId` and `FormSlug.formId`, plus `ACTIVE` / `RETIRED` checks. Those two unique foreign keys can point at different rows. PostgreSQL `CHECK` constraints also cannot be deferred, so an immediate check rejects the create order that inserts `FormSlug` before the back-link is set.

The demo seed uses the readable slugs `product-feedback-survey` and `beta-waitlist`. Those URLs must stay reserved for the demo fixtures. The product API refuses to delete or unpublish those two forms.

## Decision

- Keep `/f/:slug` and the slug-only public API.
- Use one `FormSlug` table. `FormSlug` has `id`, unique `slug`, and boolean `reserved`.
- `Form` has no slug string column. `Form.formSlugId` is required and unique, and references `FormSlug.id`. That is the only relationship between the two tables.
- `Form.formSlugId` uses `ON DELETE RESTRICT`. That blocks deleting a referenced slug row. Unlinked slug rows stay protected by database triggers that reject `DELETE` and `TRUNCATE` on `FormSlug`.
- Public lookup joins `FormSlug.slug` to the `Form` that references it. No matching form returns `404`.
- A `FormSlug` row that no form references is unlinked. For an ordinary slug, that means retired. Retirement needs no extra state column and no slug-table update on delete.
- Ordinary create inserts a new `FormSlug`, then inserts `Form` with `formSlugId`, in one transaction.
- Only seed may attach a form to an existing reserved `FormSlug` row.
- Authenticated form list and detail responses return the slug from `FormSlug`.
- If a requested slug is taken, reserved, or retired, assign a short random suffix and retry the whole transaction, with a bounded retry count.
- Reserve `product-feedback-survey` and `beta-waitlist` with `reserved = true`. Every other slug has `reserved = false`. Ordinary form creation cannot take those slugs.
- Never delete or un-reserve the two demo reserved slugs. The product API refuses to delete or unpublish the two canonical demo forms. If a canonical form is missing from the database, reseed may recreate that same fixture on the same reserved row.
- Fix a form slug at creation. Updates do not change it.
- When an ordinary form is deleted, leave its `FormSlug` row in place. An old public URL must not later open a different form.
- A future user-delete cascade may delete forms. It must not delete `FormSlug` rows.

Living rules stay in [SPEC.md](../../SPEC.md).

## Alternatives Considered

| Alternative                                           | Why Rejected                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| Unique `(userId, slug)` with `/f/:slug`               | Public lookup is ambiguous when two users share a slug                            |
| Unique `Form.slug` plus unique `RetiredFormSlug.slug` | Two table constraints do not create one namespace                                 |
| Keep a copied slug string on `Form`                   | Two stored copies can drift                                                       |
| Optional `FormSlug.formId` as the only link           | A form can exist with no slug row                                                 |
| Bidirectional `Form.formSlugId` and `FormSlug.formId` | The two unique keys can disagree, and create needs a reverse update               |
| Deferred `CHECK` constraints for slug state           | PostgreSQL `CHECK` constraints cannot be deferred                                 |
| Deferred constraint triggers for slug lifecycle       | Unnecessary once retirement is an unlinked `FormSlug` row                         |
| Put an owner handle in the public URL                 | `User` has no unique public handle; this would change the written public contract |
| Public URL uses form `id`                             | Replaces the readable slug URLs already specified, including the demo seed URLs   |
| Reuse a slug after delete                             | An old shared link could open someone else's form                                 |
| Un-reserve the two demo slugs on delete               | Reseed could not restore the canonical demo URLs                                  |

## Consequences

### Positive

- One public slug maps to at most one namespace row.
- Every form has exactly one slug row, through one foreign key.
- Create and delete need no reverse pointer and no deferred constraint.
- Demo fixture URLs stay stable across reseed.
- Copied public links keep working after title edits.

### Negative

- Two users cannot keep the same readable slug. The later form gets a suffix.
- Deleted ordinary slugs stay unavailable.
- Public lookup always joins `FormSlug` to `Form`.

### Risks

- Concurrent creates can race. Mitigation: unique `FormSlug.slug` plus whole-transaction retry with a new suffix.
- A user could try to occupy a seed slug before the first seed. Mitigation: insert the two reserved rows in Milestone 1, and enforce the reservation on the first create route in Milestone 2.
- Ordinary create could attach to an unlinked reserved or retired row. Mitigation: ordinary creates always insert a new `FormSlug`; only seed reattaches a reserved fixture.
- A later delete path could remove an unlinked `FormSlug` row. `ON DELETE RESTRICT` does not block that. Mitigation: migration triggers reject `DELETE` and `TRUNCATE` on `FormSlug`.

## References

- [SPEC.md](../../SPEC.md) data model, public routes, and seed contract
- [ADR-000_TEMPLATE.md](ADR-000_TEMPLATE.md)
- [PostgreSQL 16 `SET CONSTRAINTS`](https://www.postgresql.org/docs/16/sql-set-constraints.html): only unique, primary key, foreign key, and exclusion constraints can be deferred
- [PostgreSQL 16 `TRUNCATE`](https://www.postgresql.org/docs/16/sql-truncate.html): `TRUNCATE` does not fire `ON DELETE` triggers; it does fire `ON TRUNCATE` triggers
