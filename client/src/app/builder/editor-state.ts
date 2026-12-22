import { allowsPlaceholder, isAnswerable, isChoiceType, type FieldType, type Form, type FormStatus } from "../forms/form-types";
import type { UpdateFormBody } from "../forms/forms-api";

// Pure editor state for the builder. Every function returns a new state; nothing here touches
// Angular, HTTP or the DOM, so the rules are unit tested directly.

export interface EditorField {
  /** Local identity, stable across saves. A loaded field uses its server id. */
  key: string;
  /** The server id, or `null` until the first save that contains the field returns. */
  id: string | null;
  type: FieldType;
  label: string;
  placeholder: string;
  required: boolean;
  options: string[];
}

export interface EditorState {
  title: string;
  description: string;
  thankYouMessage: string;
  status: FormStatus;
  /** The revision of the form this editor last received from the server (plan P12). */
  updatedAt: string;
  fields: EditorField[];
}

let keyCounter = 0;

export function newFieldKey(): string {
  keyCounter += 1;
  return `new-${keyCounter}`;
}

export function fromForm(form: Form): EditorState {
  return {
    title: form.title,
    description: form.description ?? "",
    thankYouMessage: form.thankYouMessage,
    status: form.status,
    updatedAt: form.updatedAt,
    fields: [...form.fields]
      .sort((a, b) => a.order - b.order)
      .map((field) => ({
        key: field.id,
        id: field.id,
        type: field.type,
        label: field.label,
        placeholder: field.placeholder ?? "",
        required: field.required,
        options: field.options ?? [],
      })),
  };
}

/** A new block starts empty; a choice block starts with one empty option row. */
export function createField(type: FieldType, key: string = newFieldKey()): EditorField {
  return { key, id: null, type, label: "", placeholder: "", required: false, options: isChoiceType(type) ? [""] : [] };
}

export function addField(state: EditorState, type: FieldType, index: number = state.fields.length): EditorState {
  const at = Math.max(0, Math.min(index, state.fields.length));
  const fields = [...state.fields];
  fields.splice(at, 0, createField(type));
  return { ...state, fields };
}

export function removeField(state: EditorState, key: string): EditorState {
  return { ...state, fields: state.fields.filter((field) => field.key !== key) };
}

export function moveField(state: EditorState, key: string, direction: -1 | 1): EditorState {
  const from = state.fields.findIndex((field) => field.key === key);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= state.fields.length) {
    return state;
  }
  const fields = [...state.fields];
  const [moved] = fields.splice(from, 1);
  if (moved === undefined) {
    return state;
  }
  fields.splice(to, 0, moved);
  return { ...state, fields };
}

/** A copy sits right after the original, has no server id yet and so becomes a new field on save. */
export function duplicateField(state: EditorState, key: string): EditorState {
  const index = state.fields.findIndex((field) => field.key === key);
  const original = state.fields[index];
  if (original === undefined) {
    return state;
  }
  const copy: EditorField = { ...original, key: newFieldKey(), id: null, options: [...original.options] };
  const fields = [...state.fields];
  fields.splice(index + 1, 0, copy);
  return { ...state, fields };
}

export type FieldPatch = Partial<Pick<EditorField, "label" | "placeholder" | "required" | "options">>;

export function patchField(state: EditorState, key: string, patch: FieldPatch): EditorState {
  return {
    ...state,
    fields: state.fields.map((field) => (field.key === key ? { ...field, ...patch } : field)),
  };
}

/** The request body: blank text becomes `null`, options only go with choice blocks, a heading is never required. */
export function toUpdateBody(state: EditorState): UpdateFormBody {
  return {
    title: state.title,
    description: state.description.trim() === "" ? null : state.description,
    thankYouMessage: state.thankYouMessage,
    status: state.status,
    updatedAt: state.updatedAt,
    fields: state.fields.map((field) => ({
      ...(field.id === null ? {} : { id: field.id }),
      type: field.type,
      label: field.label,
      placeholder: allowsPlaceholder(field.type) && field.placeholder.trim() !== "" ? field.placeholder : null,
      required: isAnswerable(field.type) && field.required,
      options: isChoiceType(field.type) ? field.options : null,
    })),
  };
}

/**
 * Applies a saved response without overwriting what was typed while the save was in flight
 * (plan P10). Only two things are taken from the server: the new revision, and the ids of the
 * fields that were new in the request. `sentKeys` lists the local keys in the order they were
 * sent, which is the order the response lists its fields in.
 */
export function mergeSaved(state: EditorState, sentKeys: readonly string[], saved: Form): EditorState {
  const idByKey = new Map<string, string>();
  sentKeys.forEach((key, index) => {
    const savedField = saved.fields[index];
    if (savedField !== undefined) {
      idByKey.set(key, savedField.id);
    }
  });
  return {
    ...state,
    updatedAt: saved.updatedAt,
    fields: state.fields.map((field) => {
      const id = idByKey.get(field.key);
      return field.id === null && id !== undefined ? { ...field, id } : field;
    }),
  };
}
