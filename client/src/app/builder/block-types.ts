import type { FieldType } from "../forms/form-types";

export interface BlockType {
  type: FieldType;
  label: string;
  hint: string;
  keywords: readonly string[];
}

export const BLOCK_TYPES: readonly BlockType[] = [
  { type: "SHORT_TEXT", label: "Short text", hint: "A single line of text", keywords: ["text", "input", "name"] },
  { type: "LONG_TEXT", label: "Long text", hint: "Several lines of text", keywords: ["textarea", "paragraph", "comment"] },
  { type: "EMAIL", label: "Email", hint: "An email address", keywords: ["mail", "address"] },
  { type: "NUMBER", label: "Number", hint: "A number", keywords: ["numeric", "digits"] },
  { type: "MULTIPLE_CHOICE", label: "Multiple choice", hint: "Pick one option", keywords: ["radio", "single", "select"] },
  { type: "CHECKBOXES", label: "Checkboxes", hint: "Pick any number of options", keywords: ["multi", "many"] },
  { type: "DROPDOWN", label: "Dropdown", hint: "Pick one from a list", keywords: ["select", "list"] },
  { type: "RATING", label: "Rating", hint: "A score from 1 to 5", keywords: ["stars", "score"] },
  { type: "HEADING", label: "Heading", hint: "A title between questions", keywords: ["title", "section", "text"] },
];

export function blockLabel(type: FieldType): string {
  return BLOCK_TYPES.find((block) => block.type === type)?.label ?? type;
}

/** The slash menu: a block matches when the query is part of its label, hint or a keyword. */
export function filterBlockTypes(query: string): BlockType[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return [...BLOCK_TYPES];
  }
  return BLOCK_TYPES.filter(
    (block) =>
      block.label.toLowerCase().includes(needle) ||
      block.hint.toLowerCase().includes(needle) ||
      block.keywords.some((keyword) => keyword.includes(needle)),
  );
}
