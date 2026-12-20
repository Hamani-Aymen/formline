import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import type { PrismaClient } from "../generated/prisma/client.js";
import { trustProxySetting, type Env } from "./env.js";
import { errorHandler } from "./error-handler.js";

export function createApp(prisma: PrismaClient, env: Env): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting(env.TRUST_PROXY_HOPS));
  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      // SPEC §9: production is same-origin; credentialed CORS is local development only.
      credentials: env.NODE_ENV !== "production",
    }),
  );
  app.use(cookieParser());

  app.get("/api/health", async (_req: Request, res: Response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: "ok", database: "up" });
    } catch (err) {
      console.error(`Health check failed: ${err instanceof Error ? err.name : typeof err}`);
      res.status(503).json({ status: "error", database: "down" });
    }
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "NOT_FOUND" });
  });

  app.use(errorHandler);

  return app;
}
