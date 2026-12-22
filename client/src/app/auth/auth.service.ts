import { HttpClient, HttpContext, HttpContextToken, HttpErrorResponse } from "@angular/common/http";
import { Injectable, inject, signal } from "@angular/core";
import { firstValueFrom, timeout } from "rxjs";
import type { ApiUser } from "./api-types";

/** Requests flagged with this token never trigger the signed-out redirect on a 401. */
export const SKIP_SIGNED_OUT_REDIRECT = new HttpContextToken<boolean>(() => false);

/** The startup `/me` call is abandoned after this long so the app always finishes bootstrapping. */
export const STARTUP_TIMEOUT_MS = 8000;

/** The answer to `verifySession`: the session works (and for whom), it ended, or the server could not be asked. */
export type SessionCheck = { kind: "active"; user: ApiUser } | { kind: "signed-out" } | { kind: "unreachable" };

interface UserResponse {
  user: ApiUser;
}

const NO_REDIRECT = new HttpContext().set(SKIP_SIGNED_OUT_REDIRECT, true);

@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly http = inject(HttpClient);
  private initialization: Promise<void> | null = null;
  private generation = 0;

  /** `undefined` until the startup `/me` call has answered, then the user or `null`. */
  readonly user = signal<ApiUser | null | undefined>(undefined);
  /**
   * True when the startup call failed with a timeout, network or server error (not a plain 401).
   * Reset only by a successful login, register or logout.
   */
  readonly initFailed = signal(false);

  initialize(): Promise<void> {
    this.initialization ??= this.loadCurrentUser();
    return this.initialization;
  }

  /** Never rejects: any failure becomes a signed-out state plus `initFailed`. */
  private async loadCurrentUser(): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get<UserResponse>("/api/auth/me", { context: NO_REDIRECT }).pipe(timeout(STARTUP_TIMEOUT_MS)),
      );
      this.setUser(response.user);
    } catch (error) {
      this.setUser(null);
      if (!(error instanceof HttpErrorResponse && error.status === 401)) {
        this.initFailed.set(true);
      }
    }
  }

  async login(email: string, password: string): Promise<ApiUser> {
    const response = await firstValueFrom(
      this.http.post<UserResponse>("/api/auth/login", { email, password }, { context: NO_REDIRECT }),
    );
    this.setUser(response.user);
    this.initFailed.set(false);
    return response.user;
  }

  async register(name: string, email: string, password: string): Promise<ApiUser> {
    const response = await firstValueFrom(
      this.http.post<UserResponse>("/api/auth/register", { name, email, password }, { context: NO_REDIRECT }),
    );
    this.setUser(response.user);
    this.initFailed.set(false);
    return response.user;
  }

  /** Clears local state only after the server answered. A failed request keeps the user signed in. */
  async logout(): Promise<void> {
    await firstValueFrom(this.http.post<void>("/api/auth/logout", {}, { context: NO_REDIRECT }));
    this.setUser(null);
    this.initFailed.set(false);
  }

  /**
   * Asks the server whether the session cookie is still valid, without touching the signed-in
   * state or redirecting. For a page that holds unsaved work and must decide what to do itself.
   */
  async verifySession(): Promise<SessionCheck> {
    try {
      const response = await firstValueFrom(
        this.http.get<UserResponse>("/api/auth/me", { context: NO_REDIRECT }).pipe(timeout(STARTUP_TIMEOUT_MS)),
      );
      return { kind: "active", user: response.user };
    } catch (error) {
      return error instanceof HttpErrorResponse && error.status === 401 ? { kind: "signed-out" } : { kind: "unreachable" };
    }
  }

  /** Identifies the current sign-in. A request captures it when sent; see `clearUser`. */
  currentGeneration(): number {
    return this.generation;
  }

  /**
   * Called by the interceptor when a protected request answers 401. `generation` is the value
   * captured when that request was sent. A stale answer (the user signed out or signed in again
   * since) changes nothing. Returns `true` when this call is the one that signed the user out.
   */
  clearUser(generation: number): boolean {
    if (generation !== this.generation || !this.user()) {
      return false;
    }
    this.setUser(null);
    return true;
  }

  private setUser(user: ApiUser | null): void {
    this.generation += 1;
    this.user.set(user);
  }
}
