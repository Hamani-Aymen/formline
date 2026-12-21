import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { CONNECTION_TIMEOUT_MS } from "../db.js";

// Test-only support. Excluded from the production build (tsconfig.build.json).

/**
 * A Prisma client that records the SQL text of every statement it sends (query events), so a test
 * can assert the statement shape. The client is typed as a plain `PrismaClient` and can be passed
 * to `createApp` unchanged.
 */
export function createQueryLoggingClient(databaseUrl: string): { prisma: PrismaClient; statements: string[] } {
  const adapter = new PrismaPg({ connectionString: databaseUrl, connectionTimeoutMillis: CONNECTION_TIMEOUT_MS });
  const prisma = new PrismaClient({ adapter, log: [{ emit: "event", level: "query" }] });
  const statements: string[] = [];
  prisma.$on("query", (event) => {
    statements.push(event.query);
  });
  return { prisma, statements };
}
