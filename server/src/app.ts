import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { extname, join } from "node:path";
import type { PrismaClient } from "../generated/prisma/client.js";
import { ApiError } from "./api-error.js";
import type { RateLimitOptions } from "./auth/rate-limits.js";
import { createAuthRouter } from "./auth/routes.js";
import { createPrismaSessionStore, type SessionStore } from "./auth/session.js";
import { trustProxySetting, type Env } from "./env.js";
import { errorHandler } from "./error-handler.js";
import { clientHeaderGuard, noStore, originGuard } from "./guards.js";
import { requestId } from "./request-id.js";

export const HEALTH_TIMEOUT_MS = 4000;

export interface AppOptions {
  healthTimeoutMs?: number;
  /** Computed once at process start (plan 5.4); the login route reads it for unknown emails. */
  dummyHash?: string;
  /** Overrides the clock for session logic (tests only). */
  now?: () => Date;
  /** Lets tests wrap the session store to drive an interleaving (plan 8.2). */
  wrapSessionStore?: (store: SessionStore) => SessionStore;
  /** Test-only limiter thresholds; defaults are the SPEC values. */
  rateLimits?: RateLimitOptions;
  /** Directory of the built Angular app. When set, it is served with an SPA fallback. */
  staticDir?: string;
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

function mountStatic(app: Express, staticDir: string): void {
  app.use(
    express.static(staticDir, {
      index: false,
      setHeaders: (res, filePath) => {
        // Hashed build assets are immutable; index.html must always be revalidated.
        res.setHeader(
          "Cache-Control",
          filePath.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable",
        );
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

export function createApp(prisma: PrismaClient, env: Env, options: AppOptions = {}): Express {
  const healthTimeoutMs = options.healthTimeoutMs ?? HEALTH_TIMEOUT_MS;
  const now = options.now ?? ((): Date => new Date());
  const baseStore = createPrismaSessionStore(prisma);
  const store = options.wrapSessionStore ? options.wrapSessionStore(baseStore) : baseStore;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting(env.TRUST_PROXY_HOPS));
  app.use(requestId);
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

  app.use(
    "/api/auth",
    createAuthRouter({
      prisma,
      env,
      store,
      now,
      dummyHash: options.dummyHash,
      rateLimits: options.rateLimits ?? {},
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
