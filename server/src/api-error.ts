import type { Response } from "express";

// The Module 3 error contract (docs/ai/M1-module-3-plan.md, 4.3 and 4.4).
// Messages are fixed strings per code: never built from input, exceptions or SQL.
export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "ORIGIN_NOT_ALLOWED"
  | "CLIENT_HEADER_REQUIRED"
  | "CANONICAL_FORM_PROTECTED"
  | "FORM_CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "EXPORT_TOO_LARGE"
  | "BAD_REQUEST"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "VALIDATION_FAILED"
  | "RATE_LIMITED"
  | "EMAIL_ALREADY_REGISTERED"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

const MESSAGES: Readonly<Record<ApiErrorCode, string>> = {
  UNAUTHENTICATED: "Authentication is required.",
  INVALID_CREDENTIALS: "The email or password is incorrect.",
  ORIGIN_NOT_ALLOWED: "The request origin is not allowed.",
  CLIENT_HEADER_REQUIRED: "A required client header is missing.",
  CANONICAL_FORM_PROTECTED: "This form is protected and cannot be changed this way.",
  FORM_CONFLICT: "The form was saved since the version you sent was loaded.",
  PAYLOAD_TOO_LARGE: "The request body is too large.",
  EXPORT_TOO_LARGE: "This form has too many responses to export as one file.",
  BAD_REQUEST: "The request could not be understood.",
  UNSUPPORTED_MEDIA_TYPE: "The request encoding is not supported.",
  VALIDATION_FAILED: "The request is invalid.",
  RATE_LIMITED: "Too many requests. Try again later.",
  EMAIL_ALREADY_REGISTERED: "An account with this email already exists.",
  NOT_FOUND: "The resource was not found.",
  INTERNAL_ERROR: "Something went wrong.",
};

export interface FieldIssue {
  path: string;
  code: string;
}

export interface ValidationDetails {
  fields: FieldIssue[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: ValidationDetails | undefined;
  readonly headers: Readonly<Record<string, string>>;

  constructor(
    status: number,
    code: ApiErrorCode,
    options: { details?: ValidationDetails; headers?: Record<string, string> } = {},
  ) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.headers = options.headers ?? {};
  }

  static validation(fields: FieldIssue[]): ApiError {
    return new ApiError(400, "VALIDATION_FAILED", { details: { fields } });
  }
}

export function sendError(res: Response, error: ApiError): void {
  for (const [name, value] of Object.entries(error.headers)) {
    res.setHeader(name, value);
  }
  const body: { error: { code: ApiErrorCode; message: string; details?: ValidationDetails } } = {
    error: { code: error.code, message: MESSAGES[error.code] },
  };
  if (error.details !== undefined) {
    body.error.details = error.details;
  }
  res.status(error.status).json(body);
}

export const internalError = (): ApiError => new ApiError(500, "INTERNAL_ERROR");
