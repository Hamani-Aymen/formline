import { Router, type NextFunction, type Request, type Response } from "express";
import { ApiError } from "../api-error.js";
import type { Env } from "../env.js";
import { authJsonParser } from "../json-body.js";
import type { AuthService } from "./auth.service.js";
import { clearSessionCookie, readSessionCookie, setSessionCookie } from "./cookies.js";
import { exceedsPasswordMaximum } from "./password-policy.js";
import { createAuthRateLimiters, type RateLimitOptions } from "./rate-limits.js";
import { getAuth, getLoginInput, setLoginInput } from "./request-context.js";
import { requireAuth } from "./require-auth.js";
import { loginSchema, parseBody, registerSchema } from "./schemas.js";
import type { SessionStore } from "./session.js";

export interface AuthRouterDeps {
  service: AuthService;
  env: Env;
  store: SessionStore;
  now: () => Date;
  rateLimits: RateLimitOptions;
}

function userBody(user: { id: string; email: string; name: string }): { user: { id: string; email: string; name: string } } {
  return { user: { id: user.id, email: user.email, name: user.name } };
}

function assertNever(value: never): never {
  throw new Error(`unhandled auth result: ${JSON.stringify(value)}`);
}

// HTTP only: parse and validate the request, call the use case, turn its result into a response
// and a cookie. The session cookie is set only after the use case has fully succeeded.
export function createAuthRouter(deps: AuthRouterDeps): Router {
  const { service, env, store, now } = deps;
  const limiters = createAuthRateLimiters(deps.rateLimits, (req) => getLoginInput(req).email);
  const router = Router();
  const parseJson = authJsonParser();
  const auth = requireAuth(env, store, now);

  router.post("/register", limiters.register, parseJson, async (req: Request, res: Response) => {
    const result = await service.register(parseBody(registerSchema, req.body));
    switch (result.kind) {
      case "created":
        setSessionCookie(res, env, result.token);
        res.status(201).json(userBody(result.user));
        return;
      case "password-policy":
        throw ApiError.validation([{ path: "password", code: result.code }]);
      case "email-taken":
        throw new ApiError(409, "EMAIL_ALREADY_REGISTERED");
      default:
        return assertNever(result);
    }
  });

  const validateLogin = (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const input = parseBody(loginSchema, req.body);
      if (exceedsPasswordMaximum(input.password)) {
        throw ApiError.validation([{ path: "password", code: "PASSWORD_TOO_LONG" }]);
      }
      setLoginInput(req, input);
      next();
    } catch (err) {
      next(err);
    }
  };

  router.post("/login", limiters.loginIp, parseJson, validateLogin, limiters.loginPair, async (req: Request, res: Response) => {
    const result = await service.login(getLoginInput(req), readSessionCookie(req, env));
    switch (result.kind) {
      case "signed-in":
        setSessionCookie(res, env, result.token);
        res.status(200).json(userBody(result.user));
        return;
      case "invalid-credentials":
        throw new ApiError(401, "INVALID_CREDENTIALS");
      default:
        return assertNever(result);
    }
  });

  router.post("/logout", async (req: Request, res: Response) => {
    // D8: idempotent. Without a valid session it is still 204 and the cookie is cleared.
    await service.logout(readSessionCookie(req, env));
    clearSessionCookie(res, env);
    res.status(204).end();
  });

  router.get("/me", auth, (_req: Request, res: Response) => {
    res.status(200).json(userBody(getAuth(res).user));
  });

  return router;
}
