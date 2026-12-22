/**
 * True for a unique-constraint violation from any constraint: Prisma `P2002` or PostgreSQL
 * `23505`, directly or anywhere in the `cause` chain. It does not say which constraint failed, so
 * callers that must act on one constraint use `isUniqueViolationOn`.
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The constraint a violation names: `pg` puts it on the error, the Prisma adapter under `meta.driverAdapterError.cause.constraint.index`. */
function constraintOf(err: unknown, depth = 0): string | null {
  if (!isRecord(err) || depth > 6) {
    return null;
  }
  const direct = err["constraint"];
  if (typeof direct === "string") {
    return direct;
  }
  if (isRecord(direct) && typeof direct["index"] === "string") {
    return direct["index"];
  }
  const meta = err["meta"];
  const adapter = isRecord(meta) ? meta["driverAdapterError"] : undefined;
  return constraintOf(isRecord(adapter) ? adapter["cause"] : undefined, depth + 1) ?? constraintOf(err["cause"], depth + 1);
}

/** A unique violation that names this constraint and no other. */
export function isUniqueViolationOn(err: unknown, constraint: string): boolean {
  return isUniqueViolation(err) && constraintOf(err) === constraint;
}
