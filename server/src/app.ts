import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import type { PrismaClient } from "../generated/prisma/client.js";
import { trustProxySetting, type Env } from "./env.js";
import { errorHandler } from "./error-handler.js";

export const HEALTH_TIMEOUT_MS = 4000;

export interface AppOptions {
  healthTimeoutMs?: number;
}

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

export function createApp(prisma: PrismaClient, env: Env, options: AppOptions = {}): Express {
  const healthTimeoutMs = options.healthTimeoutMs ?? HEALTH_TIMEOUT_MS;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting(env.TRUST_PROXY_HOPS));
  app.use(
    helmet({
      contentSecurityPolicy: false,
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

  app.get("/api/health", async (_req: Request, res: Response) => {
    try {
      await withTimeout(Promise.resolve(prisma.$queryRaw`SELECT 1`), healthTimeoutMs);
      res.status(200).json({ status: "ok", database: "up" });
    } catch (err) {
      console.error(`Health check failed: ${err instanceof Error ? err.name : typeof err}`);
      res.status(503).json({ status: "error", database: "down" });
    }
  });

  // Placeholder error bodies. The API error envelope is decided in Module 3.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "NOT_FOUND" });
  });

  app.use(errorHandler);

  return app;
}
