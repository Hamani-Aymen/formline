import { hashPassword, verifyPassword } from "../password.js";
import { DEMO_EMAIL } from "../seed/fixtures.js";
import { checkPasswordPolicy, type PasswordPolicyCode } from "./password-policy.js";
import type { LoginInput, RegisterInput } from "./schemas.js";
import type { SessionRepository } from "./session.repository.js";
import { generateSessionToken, hashSessionToken, newSessionTimes } from "./session.js";
import type { UserRecord, UserRepository } from "./user.repository.js";

// The auth use cases. This module knows the rules (password policy, the reserved demo email,
// generic credential failures, session replacement) and nothing about HTTP or Prisma: results
// are plain values and the route layer turns them into responses and cookies.

export type RegisterResult =
  | { kind: "created"; user: UserRecord; token: string }
  | { kind: "password-policy"; code: PasswordPolicyCode }
  | { kind: "email-taken" };

export type LoginResult =
  | { kind: "signed-in"; user: UserRecord; token: string }
  | { kind: "invalid-credentials" };

export interface AuthService {
  register(input: RegisterInput): Promise<RegisterResult>;
  /** `heldToken` is the session token the browser already holds, if any (D4(b)). */
  login(input: LoginInput, heldToken: string | undefined): Promise<LoginResult>;
  logout(token: string | undefined): Promise<void>;
}

export interface AuthServiceDeps {
  users: UserRepository;
  sessions: SessionRepository;
  /** Computed once at process start (plan 5.4); used for unknown emails. */
  dummyHash: string;
  now: () => Date;
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const { users, sessions, dummyHash, now } = deps;

  return {
    async register(input) {
      const policy = checkPasswordPolicy(input.password);
      if (policy !== null) {
        return { kind: "password-policy", code: policy };
      }
      // D7: the demo identity is reserved, whether or not a demo row exists.
      if (input.email === DEMO_EMAIL) {
        return { kind: "email-taken" };
      }

      // Hashing runs outside any database transaction, before any write.
      const passwordHash = await hashPassword(input.password);
      const token = generateSessionToken();
      const created = await users.createWithSession({
        email: input.email,
        name: input.name,
        passwordHash,
        session: { tokenHash: hashSessionToken(token), ...newSessionTimes(now()) },
      });
      if (created.kind === "email-taken") {
        return created;
      }
      return { kind: "created", user: created.user, token };
    },

    async login(input, heldToken) {
      const user = await users.findByEmail(input.email);

      // Verification failures (a throw or `false`) are all the same generic result. A database
      // failure above or below is an error, never a credential failure. Only `verifyPassword`
      // is inside the try block.
      let verified = false;
      try {
        verified = await verifyPassword(user?.passwordHash ?? dummyHash, input.password);
      } catch {
        // D4(a): after a throw, run one best-effort dummy verify to narrow the timing gap.
        try {
          await verifyPassword(dummyHash, input.password);
        } catch {
          // ignored on purpose: the result is the generic failure either way
        }
      }
      if (user === null || !verified) {
        return { kind: "invalid-credentials" };
      }

      const token = generateSessionToken();
      await sessions.replaceForLogin(
        { userId: user.id, tokenHash: hashSessionToken(token), ...newSessionTimes(now()) },
        heldToken === undefined ? undefined : hashSessionToken(heldToken),
      );
      return { kind: "signed-in", user: { id: user.id, email: user.email, name: user.name }, token };
    },

    async logout(token) {
      if (token !== undefined) {
        await sessions.deleteByTokenHash(hashSessionToken(token));
      }
    },
  };
}
