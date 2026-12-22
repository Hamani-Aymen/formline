import { HttpClient, HttpContext } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { SKIP_SIGNED_OUT_REDIRECT } from "../auth/auth.service";
import type { FieldType, Form, FormStatus, FormSummary } from "./form-types";

/**
 * A builder save that answers 401 must not send the user to the sign-in page: that would throw
 * away the edits on screen. The builder keeps them and says the session ended.
 */
const KEEP_PAGE_ON_401 = new HttpContext().set(SKIP_SIGNED_OUT_REDIRECT, true);

/** The body of `PUT /api/forms/:id`. A new field has no `id`; `order` is the array position. */
export interface UpdateFormBody {
  title: string;
  description: string | null;
  thankYouMessage: string;
  status: FormStatus;
  updatedAt: string;
  fields: {
    id?: string;
    type: FieldType;
    label: string;
    placeholder: string | null;
    required: boolean;
    options: string[] | null;
  }[];
}

@Injectable({ providedIn: "root" })
export class FormsApi {
  private readonly http = inject(HttpClient);

  async list(): Promise<FormSummary[]> {
    const response = await firstValueFrom(this.http.get<{ forms: FormSummary[] }>("/api/forms"));
    return response.forms;
  }

  async get(id: string): Promise<Form> {
    const response = await firstValueFrom(this.http.get<{ form: Form }>(`/api/forms/${id}`));
    return response.form;
  }

  /** Without a title the server creates "Untitled form". */
  async create(title?: string): Promise<Form> {
    const body = title === undefined ? {} : { title };
    const response = await firstValueFrom(this.http.post<{ form: Form }>("/api/forms", body));
    return response.form;
  }

  async save(id: string, body: UpdateFormBody): Promise<Form> {
    const response = await firstValueFrom(this.http.put<{ form: Form }>(`/api/forms/${id}`, body, { context: KEEP_PAGE_ON_401 }));
    return response.form;
  }

  async duplicate(id: string): Promise<Form> {
    const response = await firstValueFrom(this.http.post<{ form: Form }>(`/api/forms/${id}/duplicate`, {}));
    return response.form;
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/api/forms/${id}`));
  }
}
