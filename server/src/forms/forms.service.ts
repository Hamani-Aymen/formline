import { FORM_LIMITS, DEFAULT_FORM_TITLE, DEFAULT_THANK_YOU_MESSAGE } from "../limits.js";
import { isStorableText } from "../text.js";
import type { FormsRepository } from "./forms.repository.js";
import { duplicateIdIssues, publishIssues } from "./publish-checks.js";
import {
  deriveBaseSlug,
  isReservedSlug,
  MAX_SLUG_RETRIES,
  plainSlug,
  randomSlugSuffix,
  suffixedSlug,
} from "./slug.js";
import type { FormRecord, FormSummary, FormUpdateInput, Issue } from "./types.js";

// The forms use cases. Rules only: no HTTP types, no `ApiError`, no Prisma. Results are plain
// values and the route layer turns them into responses (same split as `auth.service.ts`).

type CreatedForm = { kind: "created"; form: FormRecord };
type NotFound = { kind: "not-found" };
type SlugTaken = { kind: "slug-taken" };
type SlugExhausted = { kind: "slug-exhausted" };

function isSlugTaken(outcome: { kind: string }): outcome is SlugTaken {
  return outcome.kind === "slug-taken";
}

export type CreateFormResult = CreatedForm | SlugExhausted;
export type DuplicateFormResult = CreatedForm | NotFound | SlugExhausted;
export type UpdateFormResult =
  | { kind: "updated"; form: FormRecord }
  | { kind: "not-found" }
  | { kind: "canonical-protected" }
  | { kind: "conflict" }
  | { kind: "invalid"; issues: Issue[] };
export type DeleteFormResult = { kind: "deleted" } | { kind: "not-found" } | { kind: "canonical-protected" };

export interface FormsService {
  list(userId: string): Promise<FormSummary[]>;
  get(userId: string, id: string): Promise<FormRecord | null>;
  create(userId: string, title: string | undefined): Promise<CreateFormResult>;
  duplicate(userId: string, id: string): Promise<DuplicateFormResult>;
  update(userId: string, id: string, input: FormUpdateInput): Promise<UpdateFormResult>;
  remove(userId: string, id: string): Promise<DeleteFormResult>;
}

export interface FormsServiceDeps {
  repository: FormsRepository;
  now: () => Date;
  /** Injectable so a test can force a slug collision. */
  slugSuffix?: () => string;
}

/** The new `updatedAt` is strictly greater than the old one, so two saves never share a revision (plan P12). */
export function nextRevision(previous: Date, now: Date): Date {
  return new Date(Math.max(now.getTime(), previous.getTime() + 1));
}

export function duplicateTitle(title: string): string {
  const cut = `Copy of ${title}`.slice(0, FORM_LIMITS.title);
  // A cut between the halves of an emoji would leave a lone surrogate, which the database cannot store.
  return isStorableText(cut) ? cut : cut.slice(0, -1);
}

export function createFormsService(deps: FormsServiceDeps): FormsService {
  const { repository, now } = deps;
  const slugSuffix = deps.slugSuffix ?? randomSlugSuffix;

  /**
   * The requested slug first (never a reserved one), then up to 8 retries with a 4-character
   * suffix. Only the repository's `slug-taken` outcome retries; any other error propagates.
   */
  async function withSlug<R extends { kind: string }>(
    title: string,
    attempt: (slug: string) => Promise<R | SlugTaken>,
  ): Promise<R | SlugExhausted> {
    const base = deriveBaseSlug(title);
    const plain = plainSlug(base);
    if (!isReservedSlug(plain)) {
      const outcome = await attempt(plain);
      if (!isSlugTaken(outcome)) {
        return outcome;
      }
    }
    for (let retry = 0; retry < MAX_SLUG_RETRIES; retry += 1) {
      const outcome = await attempt(suffixedSlug(base, slugSuffix()));
      if (!isSlugTaken(outcome)) {
        return outcome;
      }
    }
    return { kind: "slug-exhausted" };
  }

  return {
    list: (userId) => repository.list(userId),

    get: (userId, id) => repository.find(userId, id),

    async create(userId, requestedTitle) {
      const title = requestedTitle ?? DEFAULT_FORM_TITLE;
      const spec = { title, thankYouMessage: DEFAULT_THANK_YOU_MESSAGE };
      return withSlug<CreatedForm>(title, (slug) => repository.create(userId, slug, spec));
    },

    async duplicate(userId, id) {
      const source = await repository.find(userId, id);
      if (source === null) {
        return { kind: "not-found" };
      }
      const title = duplicateTitle(source.title);
      return withSlug<CreatedForm | NotFound>(title, (slug) => repository.duplicate(userId, id, slug, title));
    },

    async update(userId, id, input) {
      const result = await repository.withOwnedForm<UpdateFormResult>(userId, id, async (locked) => {
        // Ownership is established and the row is locked: only now may a canonical form be refused.
        if (locked.isCanonical && input.status !== "PUBLISHED") {
          return { kind: "canonical-protected" };
        }
        if (input.updatedAt.getTime() !== locked.current.updatedAt.getTime()) {
          return { kind: "conflict" };
        }
        // Content checks come last, so a missing or foreign form is a 404 whatever the body holds.
        const issues = [...duplicateIdIssues(input.fields), ...(input.status === "PUBLISHED" ? publishIssues(input.fields) : [])];
        if (issues.length > 0) {
          return { kind: "invalid", issues };
        }
        const known = new Set(locked.current.fields.map((field) => field.id));
        const unknownIds: Issue[] = input.fields.flatMap((field, index) =>
          field.id !== undefined && !known.has(field.id) ? [{ path: `fields.${index}.id`, code: "FIELD_INVALID" }] : [],
        );
        if (unknownIds.length > 0) {
          return { kind: "invalid", issues: unknownIds };
        }
        const form = await locked.replace({
          title: input.title,
          description: input.description,
          thankYouMessage: input.thankYouMessage,
          status: input.status,
          fields: input.fields,
          updatedAt: nextRevision(locked.current.updatedAt, now()),
        });
        return { kind: "updated", form };
      });
      return result.kind === "not-found" ? { kind: "not-found" } : result.value;
    },

    async remove(userId, id) {
      const result = await repository.withOwnedForm<DeleteFormResult>(userId, id, async (locked) => {
        if (locked.isCanonical) {
          return { kind: "canonical-protected" };
        }
        await locked.remove();
        return { kind: "deleted" };
      });
      return result.kind === "not-found" ? { kind: "not-found" } : result.value;
    },
  };
}
