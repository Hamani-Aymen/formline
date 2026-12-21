import { Router, type Request, type Response } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../api-error.js";
import type { Env } from "../env.js";
import { authJsonParser } from "../json-body.js";
import { hashPassword, verifyPassword } from "../password.js";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "./cookies.js";
import { checkPasswordPolicy, exceedsPasswordMaximum, passwordPolicyError } from "./password-policy.js";
import { createAuthRateLimiters, type RateLimitOptions } from "./rate-limits.js";
import { getAuth, requireAuth } from "./require-auth.js";
import { loginSchema, parseBody, registerSchema, type LoginInput } from "./schemas.js";
import {
  generateSessionToken,
  hashSessionToken,
  newSessionTimes,
  type SessionStore,
} from "./session.js";

export const DEMO_EMAIL = "demo@formline.app";

export interface AuthDeps {
  prisma: PrismaClient;
  env: Env;
  store: SessionStore;
  now: () => Date;
  dummyHash: string | undefined;
  rateLimits: RateLimitOptions;
}

function isUniqueViolation(err: unknown): boolean {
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

function userBody(user: { id: string; email: string; name: string }): { user: { id: string; email: string; name: string } } {
  return { user: { id: user.id, email: user.email, name: user.name } };
}

const LOGIN_INPUT_KEY = "loginInput";

function readLoginInput(res: Response): LoginInput {
  return res.locals[LOGIN_INPUT_KEY] as LoginInput;
}

export function createAuthRouter(deps: AuthDeps): Router {
  const { prisma, env, store, now } = deps;
  const limiters = createAuthRateLimiters(deps.rateLimits, (res) => readLoginInput(res).email);
  const router = Router();
  const parseJson = authJsonParser();
  const auth = requireAuth(env, store, now);

  router.post("/register", limiters.register, parseJson, async (req: Request, res: Response) => {
    const input = parseBody(registerSchema, req.body);
    const policy = checkPasswordPolicy(input.password);
    if (policy !== null) {
      throw passwordPolicyError(policy);
    }
    // D7: the demo identity is reserved, whether or not a demo row exists.
    if (input.email === DEMO_EMAIL) {
      throw new ApiError(409, "EMAIL_ALREADY_REGISTERED");
    }

    // Hashing runs outside any database transaction, before any write.
    const passwordHash = await hashPassword(input.password);
    const token = generateSessionToken();
    const times = newSessionTimes(now());

    let user: { id: string; email: string; name: string };
    try {
      // One atomic write: the user and the first session exist together or not at all.
      user = await prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          sessions: { create: { tokenHash: hashSessionToken(token), ...times } },
        },
        select: { id: true, email: true, name: true },
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ApiError(409, "EMAIL_ALREADY_REGISTERED");
      }
      throw err;
    }

    setSessionCookie(res, env, token);
    res.status(201).json(userBody(user));
  });

  const validateLogin = (req: Request, res: Response, next: (err?: unknown) => void): void => {
    try {
      const input = parseBody(loginSchema, req.body);
      if (exceedsPasswordMaximum(input.password)) {
        throw ApiError.validation([{ path: "password", code: "PASSWORD_TOO_LONG" }]);
      }
      res.locals[LOGIN_INPUT_KEY] = input;
      next();
    } catch (err) {
      next(err);
    }
  };

  router.post("/login", limiters.loginIp, parseJson, validateLogin, limiters.loginPair, async (req: Request, res: Response) => {
    const { email, password } = readLoginInput(res);

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, passwordHash: true },
    });

    if (deps.dummyHash === undefined) {
      throw new Error("dummy hash is not configured");
    }
    const dummyHash = deps.dummyHash;

    // Verification failures (a throw or `false`) are all the same generic 401. A database failure
    // above or below is a 500, never a 401. Only `verifyPassword` is inside the try block.
    let verified = false;
    try {
      verified = await verifyPassword(user?.passwordHash ?? dummyHash, password);
    } catch {
      // D4(a): after a throw, run one best-effort dummy verify to narrow the timing gap.
      try {
        await verifyPassword(dummyHash, password);
      } catch {
        // ignored on purpose: the response is the generic 401 either way
      }
    }

    if (user === null || !verified) {
      throw new ApiError(401, "INVALID_CREDENTIALS");
    }

    // D4(b): remove the session the browser already holds (cleanup of the replaced row).
    const incoming = readSessionCookie(req, env);
    if (incoming !== undefined) {
      await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(incoming) } });
    }

    const token = generateSessionToken();
    await prisma.session.create({
      data: { userId: user.id, tokenHash: hashSessionToken(token), ...newSessionTimes(now()) },
    });
    setSessionCookie(res, env, token);
    res.status(200).json(userBody(user));
  });

  router.post("/logout", async (req: Request, res: Response) => {
    // D8: idempotent. Without a valid session it is still 204 and the cookie is cleared.
    const token = readSessionCookie(req, env);
    if (token !== undefined) {
      await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
    }
    clearSessionCookie(res, env);
    res.status(204).end();
  });

  router.get("/me", auth, (_req: Request, res: Response) => {
    res.status(200).json(userBody(getAuth(res).user));
  });

  return router;
}
