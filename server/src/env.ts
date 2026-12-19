import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { z } from "zod";

loadEnv({ path: resolve(process.cwd(), "../.env") });
loadEnv({ path: resolve(process.cwd(), ".env") });

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  CLIENT_ORIGIN: z.string().url().default("http://localhost:4200"),
  TRUST_PROXY_HOPS: z.string().default("false"),
});

export type Env = z.infer<typeof envSchema>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}

export function trustProxySetting(hops: string): boolean | number {
  if (hops === "false" || hops === "0") {
    return false;
  }
  const parsed = Number(hops);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error("TRUST_PROXY_HOPS must be false or a positive integer");
  }
  return parsed;
}
