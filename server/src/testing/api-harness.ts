import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { generateSessionToken, hashSessionToken, newSessionTimes } from "../auth/session.js";
import type { Env } from "../env.js";

// Helpers for API tests of the authenticated and public routes. Users have a unique email in a
// per-suite domain, and the suite deletes them afterwards (their forms, fields and submissions
// cascade; `FormSlug` rows stay by design, so titles in these tests are unique).

export interface TestUser {
  id: string;
  cookie: string;
}

export async function createTestUser(prisma: PrismaClient, emailDomain: string): Promise<TestUser> {
  const user = await prisma.user.create({
    data: { email: `user-${randomUUID()}${emailDomain}`, name: "Test User", passwordHash: "not-a-real-hash" },
    select: { id: true },
  });
  const token = generateSessionToken();
  await prisma.session.create({
    data: { userId: user.id, tokenHash: hashSessionToken(token), ...newSessionTimes(new Date()) },
  });
  return { id: user.id, cookie: `formline_session=${token}` };
}

export function uniqueTitle(label = "Survey"): string {
  return `${label} ${randomUUID()}`;
}

export interface ApiClient {
  get(path: string, user?: TestUser): request.Test;
  post(path: string, user?: TestUser): request.Test;
  put(path: string, user?: TestUser): request.Test;
  delete(path: string, user?: TestUser): request.Test;
}

/** Requests that carry the Origin and client header every state-changing call needs. */
export function apiClient(app: Express, env: Env): ApiClient {
  const prepare = (test: request.Test, user: TestUser | undefined): request.Test => {
    const base = test.set("Origin", env.CLIENT_ORIGIN).set("X-Formline-Request", "1");
    return user === undefined ? base : base.set("Cookie", user.cookie);
  };
  return {
    get: (path, user) => prepare(request(app).get(path), user),
    post: (path, user) => prepare(request(app).post(path), user),
    put: (path, user) => prepare(request(app).put(path), user),
    delete: (path, user) => prepare(request(app).delete(path), user),
  };
}

export interface FieldBody {
  id?: string;
  type: string;
  label: string;
  placeholder?: string | null;
  required: boolean;
  options?: string[] | null;
}

export function textField(label: string, overrides: Partial<FieldBody> = {}): FieldBody {
  return { type: "SHORT_TEXT", label, required: false, ...overrides };
}

export interface SavedForm {
  id: string;
  title: string;
  description: string | null;
  status: "DRAFT" | "PUBLISHED";
  thankYouMessage: string;
  slug: string;
  isCanonical: boolean;
  createdAt: string;
  updatedAt: string;
  fields: { id: string; type: string; label: string; placeholder: string | null; required: boolean; options: string[] | null; order: number }[];
}

export function updateBody(form: SavedForm, changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: form.title,
    description: form.description,
    thankYouMessage: form.thankYouMessage,
    status: form.status,
    updatedAt: form.updatedAt,
    fields: form.fields.map((field) => ({
      id: field.id,
      type: field.type,
      label: field.label,
      placeholder: field.placeholder,
      required: field.required,
      options: field.options,
    })),
    ...changes,
  };
}

/** Creates a form through the API (so it has a real slug) and returns it. */
export async function createForm(api: ApiClient, user: TestUser, title = uniqueTitle()): Promise<SavedForm> {
  const response = await api.post("/api/forms", user).send({ title });
  if (response.status !== 201) {
    throw new Error(`create form failed with ${response.status}`);
  }
  return (response.body as { form: SavedForm }).form;
}

/** Saves fields and status through the API and returns the saved form. */
export async function saveForm(
  api: ApiClient,
  user: TestUser,
  form: SavedForm,
  changes: Record<string, unknown>,
): Promise<SavedForm> {
  const response = await api.put(`/api/forms/${form.id}`, user).send(updateBody(form, changes));
  if (response.status !== 200) {
    throw new Error(`save form failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return (response.body as { form: SavedForm }).form;
}
