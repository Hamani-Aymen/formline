import { HttpClient, HttpContext, HttpContextToken, HttpErrorResponse } from "@angular/common/http";
import { Injectable, inject, signal } from "@angular/core";
import { firstValueFrom } from "rxjs";
import type { ApiUser } from "./api-types";

/** Requests flagged with this token never trigger the signed-out redirect on a 401. */
export const SKIP_SIGNED_OUT_REDIRECT = new HttpContextToken<boolean>(() => false);

interface UserResponse {
  user: ApiUser;
}

const NO_REDIRECT = new HttpContext().set(SKIP_SIGNED_OUT_REDIRECT, true);

@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly http = inject(HttpClient);
  private initialization: Promise<void> | null = null;

  /** `undefined` until the startup `/me` call has answered, then the user or `null`. */
  readonly user = signal<ApiUser | null | undefined>(undefined);
  /** True when the startup call failed with a network or server error (not a plain 401). */
  readonly initFailed = signal(false);

  initialize(): Promise<void> {
    this.initialization ??= this.loadCurrentUser();
    return this.initialization;
  }

  private async loadCurrentUser(): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get<UserResponse>("/api/auth/me", { context: NO_REDIRECT }),
      );
      this.user.set(response.user);
    } catch (error) {
      this.user.set(null);
      if (!(error instanceof HttpErrorResponse && error.status === 401)) {
        this.initFailed.set(true);
      }
    }
  }

  async login(email: string, password: string): Promise<ApiUser> {
    const response = await firstValueFrom(
      this.http.post<UserResponse>("/api/auth/login", { email, password }, { context: NO_REDIRECT }),
    );
    this.user.set(response.user);
    return response.user;
  }

  async register(name: string, email: string, password: string): Promise<ApiUser> {
    const response = await firstValueFrom(
      this.http.post<UserResponse>("/api/auth/register", { name, email, password }, { context: NO_REDIRECT }),
    );
    this.user.set(response.user);
    return response.user;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post<void>("/api/auth/logout", {}, { context: NO_REDIRECT }));
    } finally {
      // Local state is cleared even when the request fails: the user asked to leave.
      this.user.set(null);
    }
  }

  /** Called by the interceptor when a protected request answers 401. */
  clearUser(): void {
    this.user.set(null);
  }
}
