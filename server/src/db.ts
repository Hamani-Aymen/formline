import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

// The pg driver default is no connection timeout. Bound it so /api/health
// answers 503 instead of hanging when PostgreSQL is unreachable.
export const CONNECTION_TIMEOUT_MS = 5000;

export function createPrismaClient(databaseUrl: string): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
  });
  return new PrismaClient({ adapter });
}
