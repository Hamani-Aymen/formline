import type { CanDeactivateFn } from "@angular/router";
import { BuilderPage, LEAVE_PROMPT } from "./builder.page";

/**
 * Asks before leaving the builder while edits are on screen that nothing will send: a failed,
 * refused or conflicting save. Plain unsaved edits do not ask; leaving the page sends them.
 */
export const leaveBuilderGuard: CanDeactivateFn<BuilderPage> = (page) => !page.hasStrandedEdits() || window.confirm(LEAVE_PROMPT);
