import { HttpErrorResponse } from "@angular/common/http";

export interface ApiUser {
  id: string;
  email: string;
  name: string;
}

export interface FieldIssue {
  path: string;
  code: string;
}

export interface ApiFailure {
  /** A server `error.code`, or `NETWORK` when no HTTP response arrived. */
  code: string;
  fields: FieldIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readFields(details: unknown): FieldIssue[] {
  if (!isRecord(details) || !Array.isArray(details["fields"])) {
    return [];
  }
  const fields: FieldIssue[] = [];
  for (const item of details["fields"] as unknown[]) {
    if (isRecord(item) && typeof item["path"] === "string" && typeof item["code"] === "string") {
      fields.push({ path: item["path"], code: item["code"] });
    }
  }
  return fields;
}

export function readApiFailure(error: unknown): ApiFailure {
  if (!(error instanceof HttpErrorResponse)) {
    return { code: "UNKNOWN", fields: [] };
  }
  if (error.status === 0) {
    return { code: "NETWORK", fields: [] };
  }
  const body: unknown = error.error;
  const envelope = isRecord(body) ? body["error"] : undefined;
  if (isRecord(envelope) && typeof envelope["code"] === "string") {
    return { code: envelope["code"], fields: readFields(envelope["details"]) };
  }
  return { code: "UNKNOWN", fields: [] };
}
