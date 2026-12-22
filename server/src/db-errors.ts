/**
 * True for a unique-constraint violation from any constraint: Prisma `P2002` or PostgreSQL
 * `23505`, directly or anywhere in the `cause` chain. It does not say which constraint failed, so
 * callers that must act on one constraint confirm it with a lookup.
 */
export function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  if (code === "P2002" || code === "23505") {
    return true;
  }
  const cause = (err as { cause?: unknown }).cause;
  return cause !== undefined && cause !== err && isUniqueViolation(cause);
}
