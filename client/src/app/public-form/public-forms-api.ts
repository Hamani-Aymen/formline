import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { firstValueFrom } from "rxjs";
import type { AnswerValue, PublicField } from "./answer-checks";

export interface PublicForm {
  title: string;
  description: string | null;
  fields: PublicField[];
}

@Injectable({ providedIn: "root" })
export class PublicFormsApi {
  private readonly http = inject(HttpClient);

  async get(slug: string): Promise<PublicForm> {
    const response = await firstValueFrom(
      this.http.get<{ form: PublicForm }>(`/api/public/forms/${encodeURIComponent(slug)}`),
    );
    return response.form;
  }

  async submit(slug: string, answers: Record<string, AnswerValue>): Promise<string> {
    const response = await firstValueFrom(
      this.http.post<{ thankYouMessage: string }>(`/api/public/forms/${encodeURIComponent(slug)}/submissions`, { answers }),
    );
    return response.thankYouMessage;
  }
}
