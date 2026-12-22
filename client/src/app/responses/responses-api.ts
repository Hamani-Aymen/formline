import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { firstValueFrom } from "rxjs";
import type { ResponsesPage } from "./responses-table";

@Injectable({ providedIn: "root" })
export class ResponsesApi {
  private readonly http = inject(HttpClient);

  list(formId: string, page: number, pageSize: number): Promise<ResponsesPage> {
    const params = new HttpParams().set("page", page).set("pageSize", pageSize);
    return firstValueFrom(this.http.get<ResponsesPage>(`/api/forms/${formId}/submissions`, { params }));
  }
}
