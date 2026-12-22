import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { basename, extname, join } from "node:path";
import type { PrismaClient } from "../generated/prisma/client.js";
import { ApiError } from "./api-error.js";
import { createAuthService, type AuthService } from "./auth/auth.service.js";
import type { RateLimitOptions } from "./auth/rate-limits.js";
import { createAuthRouter } from "./auth/routes.js";
import { createPrismaSessionRepository, createPrismaSessionStore } from "./auth/session.repository.js";
import type { SessionStore } from "./auth/session.js";
import { createPrismaUserRepository } from "./auth/user.repository.js";
import { trustProxySetting, type Env } from "./env.js";
import { errorHandler } from "./error-handler.js";
import { clientHeaderGuard, noStore, originGuard } from "./guards.js";
import { createPrismaFormsRepository } from "./forms/forms.repository.js";
import { createFormsService } from "./forms/forms.service.js";
import { createFormsRouter } from "./forms/routes.js";
import { createPrismaPublicFormsRepository } from "./public-forms/public-forms.repository.js";
import { createPublicFormsService } from "./public-forms/public-forms.service.js";
import type { PublicRateLimitOptions } from "./public-forms/rate-limits.js";
import { createPublicFormsRouter } from "./public-forms/routes.js";
import { requestId } from "./request-id.js";
import { createPrismaResponsesRepository } from "./responses/responses.repository.js";
import { createResponsesService } from "./responses/responses.service.js";
import { createResponsesRouter } from "./responses/routes.js";

export const HEALTH_TIMEOUT_MS = 4000;

export interface AppOptions {
  healthTimeoutMs?: number;
  /**
   * Computed once at process start (plan 5.4); login verifies against it for unknown emails.
   * Required, so an app can never be built in a state where login fails after the user lookup.
   */
  dummyHash: string;
  /** Overrides the clock for session logic (tests only). */
  now?: () => Date;
  /** Lets tests wrap the session store to drive an interleaving (plan 8.2). */
  wrapSessionStore?: (store: SessionStore) => SessionStore;
  /** Test-only limiter thresholds; defaults are the SPEC values. */
  rateLimits?: RateLimitOptions;
  /** Test-only limiter thresholds for the public routes; defaults are 60 GET and 10 POST per minute per IP. */
  publicRateLimits?: PublicRateLimitOptions;
  /** Test-only: replaces the random slug suffix so a collision can be forced. */
  slugSuffix?: () => string;
  /** Test-only: replaces the database-backed auth use cases so HTTP behaviour can be tested without a database. */
  authService?: AuthService;
  /** Directory of the built Angular app. When set, it is served with an SPA fallback. */
  staticDir?: string;
  /** Test-only: replaces the 25 MiB cap on a CSV export so the refusal can be reached with a few rows. */
  exportLimitBytes?: number;
}

// D13: scripts from the same origin only, inline styles allowed (Angular injects component styles).
export const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", "data:"],
  fontSrc: ["'self'"],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  frameAncestors: ["'none'"],
  formAction: ["'self'"],
} as const;

// Bounds the whole health query, not just connection acquisition. The losing
// query promise stays attached to the race, so a late rejection is not unhandled.
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error("health query timed out");
      error.name = "HealthTimeoutError";
      reject(error);
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

// Angular's production build fingerprints asset names (`main-ABCD1234.js`). Only those names are
// safe to cache forever; anything else (index.html, favicon, ...) is revalidated.
const FINGERPRINTED_ASSET = /-[A-Z0-9]{8}\.[A-Za-z0-9]+$/u;

export function staticCacheControl(filePath: string): string {
  return FINGERPRINTED_ASSET.test(basename(filePath)) ? "public, max-age=31536000, immutable" : "no-cache";
}

function mountStatic(app: Express, staticDir: string): void {
  app.use(
    express.static(staticDir, {
      index: false,
      setHeaders: (res, filePath) => {
        res.setHeader("Cache-Control", staticCacheControl(filePath));
      },
    }),
  );
  // SPA fallback: GET and HEAD for non-API paths without a file extension that accept HTML.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || extname(req.path) !== "" || req.accepts("html") === false) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(join(staticDir, "index.html"), (err) => {
      if (err) {
        next(err);
      }
    });
  });
}

export function createApp(prisma: PrismaClient, env: Env, options: AppOptions): Express {
  const healthTimeoutMs = options.healthTimeoutMs ?? HEALTH_TIMEOUT_MS;
  const now = options.now ?? ((): Date => new Date());
  const baseStore = createPrismaSessionStore(prisma);
  const store = options.wrapSessionStore ? options.wrapSessionStore(baseStore) : baseStore;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting(env.TRUST_PROXY_HOPS));
  // D1: the request id belongs to API responses only, not to static files.
  app.use("/api", requestId);
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: CSP_DIRECTIVES },
    }),
  );
  // SPEC §9: production serves Angular and Express from one origin, so CORS is not mounted there.
  // Outside production the local Angular dev origin is allowlisted with credentials.
  if (env.NODE_ENV !== "production") {
    app.use(
      cors({
        origin: env.CLIENT_ORIGIN,
        credentials: true,
      }),
    );
  }
  app.use(cookieParser());
  app.use("/api", noStore);

  app.get("/api/health", async (_req: Request, res: Response) => {
    try {
      await withTimeout(Promise.resolve(prisma.$queryRaw`SELECT 1`), healthTimeoutMs);
      res.status(200).json({ status: "ok", database: "up" });
    } catch (err) {
      console.error(`Health check failed: ${err instanceof Error ? err.name : typeof err}`);
      res.status(503).json({ status: "error", database: "down" });
    }
  });

  // Request guards (plan 5.1 and 9.1): state-changing /api requests need the right Origin and header.
  app.use("/api", originGuard(env.CLIENT_ORIGIN), clientHeaderGuard);

  const authService =
    options.authService ??
    createAuthService({
      users: createPrismaUserRepository(prisma),
      sessions: createPrismaSessionRepository(prisma),
      dummyHash: options.dummyHash,
      now,
    });
  app.use(
    "/api/auth",
    createAuthRouter({ service: authService, env, store, now, rateLimits: options.rateLimits ?? {} }),
  );

  const formsService = createFormsService({
    repository: createPrismaFormsRepository(prisma),
    now,
    ...(options.slugSuffix === undefined ? {} : { slugSuffix: options.slugSuffix }),
  });
  app.use("/api/forms", createFormsRouter({ service: formsService, env, store, now }));
  app.use(
    "/api/forms",
    createResponsesRouter({
      service: createResponsesService(createPrismaResponsesRepository(prisma), {
        ...(options.exportLimitBytes === undefined ? {} : { exportLimitBytes: options.exportLimitBytes }),
      }),
      env,
      store,
      now,
    }),
  );
  app.use(
    "/api/public/forms",
    createPublicFormsRouter({
      service: createPublicFormsService(createPrismaPublicFormsRepository(prisma)),
      rateLimits: options.publicRateLimits ?? {},
    }),
  );

  // An unknown /api path is a JSON 404 and never falls back to the SPA.
  app.use("/api", (_req: Request, _res: Response, next: NextFunction) => {
    next(new ApiError(404, "NOT_FOUND"));
  });

  if (options.staticDir !== undefined) {
    mountStatic(app, options.staticDir);
  }

  app.use((_req: Request, _res: Response, next: NextFunction) => {
    next(new ApiError(404, "NOT_FOUND"));
  });

  app.use(errorHandler);

  return app;
}
