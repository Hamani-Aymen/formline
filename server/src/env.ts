import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";
import { z } from "zod";

// Single local env file: the repository-root `.env` (run commands from `server/`).
// Real environment variables always win over the file.
loadEnv({ path: resolve(process.cwd(), "../.env"), quiet: true });

// CLIENT_ORIGIN is compared with the `Origin` header by exact string equality, so it must be a
// bare origin (scheme, host, optional port): no path, query, fragment or trailing slash.
function isBareOrigin(value: string): boolean {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}

function isValidTrustProxyHops(value: string): boolean {
  try {
    trustProxySetting(value);
    return true;
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CLIENT_ORIGIN: z
      .string()
      .url()
      .refine(isBareOrigin, "CLIENT_ORIGIN must be an origin such as http://localhost:4200, without a path")
      .optional(),
    TRUST_PROXY_HOPS: z
      .string()
      .refine(isValidTrustProxyHops, "TRUST_PROXY_HOPS must be false or a positive integer")
      .optional(),
  })
  .superRefine((value, ctx) => {
    // D10: the origin guard compares against CLIENT_ORIGIN, so production never guesses it.
    if (value.NODE_ENV === "production" && value.CLIENT_ORIGIN === undefined) {
      ctx.addIssue({ code: "custom", path: ["CLIENT_ORIGIN"], message: "CLIENT_ORIGIN is required in production" });
    }
  })
  .transform((value) => ({
    ...value,
    CLIENT_ORIGIN: value.CLIENT_ORIGIN ?? "http://localhost:4200",
    // SPEC §9: production default is 1 hop, local default is false.
    TRUST_PROXY_HOPS: value.TRUST_PROXY_HOPS ?? (value.NODE_ENV === "production" ? "1" : "false"),
  }));

export type Env = z.infer<typeof envSchema>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}

export function trustProxySetting(hops: string): boolean | number {
  if (hops === "false" || hops === "0") {
    return false;
  }
  const parsed = Number(hops);
  if (!/^[1-9]\d*$/u.test(hops) || !Number.isSafeInteger(parsed)) {
    throw new Error("TRUST_PROXY_HOPS must be false or a positive integer");
  }
  return parsed;
}
