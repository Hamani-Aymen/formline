import { z } from "zod";
import { fieldTypeRules, FIELD_TYPES, type FieldType } from "../field-types.js";
import { FORM_LIMITS } from "../limits.js";
import { isStorableText, storableString } from "../text.js";
import type { FieldInput, FormUpdateInput } from "./types.js";

// Request schemas for the forms routes. Strict objects: an unknown key is a validation failure.

const nullableText = (max: number) => storableString(max).nullable().optional();

const fieldSchema = z
  .strictObject({
    id: z.guid().optional(),
    type: z.enum(FIELD_TYPES),
    label: storableString(FORM_LIMITS.label),
    placeholder: nullableText(FORM_LIMITS.placeholder),
    required: z.boolean(),
    options: z.array(storableString(FORM_LIMITS.option)).max(FORM_LIMITS.maxOptions).nullable().optional(),
  })
  .superRefine((field, ctx) => {
    const rules = fieldTypeRules(field.type);
    const placeholder = field.placeholder ?? "";
    if (placeholder.trim() !== "" && !rules.placeholder) {
      ctx.addIssue({ code: "custom", message: "invalid", path: ["placeholder"] });
    }
    if (!rules.choice && field.options !== undefined && field.options !== null) {
      ctx.addIssue({ code: "custom", message: "invalid", path: ["options"] });
    }
    if (!rules.answer && field.required) {
      ctx.addIssue({ code: "custom", message: "invalid", path: ["required"] });
    }
  })
  .transform((field): FieldInput => normalizeField(field.type, field));

function normalizeField(
  type: FieldType,
  field: { id?: string | undefined; label: string; placeholder?: string | null | undefined; required: boolean; options?: string[] | null | undefined },
): FieldInput {
  const rules = fieldTypeRules(type);
  const placeholder = field.placeholder ?? null;
  const normalized: FieldInput = {
    type,
    label: field.label,
    placeholder: rules.placeholder && placeholder !== null && placeholder.trim() !== "" ? placeholder : null,
    required: field.required,
    options: rules.choice ? (field.options ?? []) : null,
  };
  if (field.id !== undefined) {
    normalized.id = field.id;
  }
  return normalized;
}

const titleSchema = z.string().trim().min(1).max(FORM_LIMITS.title).refine(isStorableText);

export const createFormSchema = z.strictObject({ title: titleSchema.optional() });
export type CreateFormInput = z.infer<typeof createFormSchema>;

export const updateFormSchema = z
  .strictObject({
    title: titleSchema,
    description: nullableText(FORM_LIMITS.description),
    thankYouMessage: storableString(FORM_LIMITS.thankYouMessage),
    status: z.enum(["DRAFT", "PUBLISHED"]),
    updatedAt: z.iso.datetime().transform((value) => new Date(value)),
    fields: z.array(fieldSchema).max(FORM_LIMITS.maxFields),
  })
  .transform(
    (body): FormUpdateInput => ({
      title: body.title,
      description: body.description === undefined || body.description === null || body.description.trim() === "" ? null : body.description,
      thankYouMessage: body.thankYouMessage,
      status: body.status,
      updatedAt: body.updatedAt,
      fields: body.fields,
    }),
  );
