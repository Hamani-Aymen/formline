import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  SESSION_IDLE_MS,
  SESSION_TOUCH_MS,
  type SessionStore,
} from "./session.js";

// Prisma implementations of the session persistence the auth module needs. Nothing here decides
// policy: the expiry algorithm lives in `session.ts`, the use cases in `auth.service.ts`.

/** The state-based reads and writes of the plan 8.2 algorithm. Each write is one SQL statement. */
export function createPrismaSessionStore(prisma: PrismaClient): SessionStore {
  return {
    async findByTokenHash(tokenHash) {
      return prisma.session.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          lastSeenAt: true,
          expiresAt: true,
          user: { select: { id: true, email: true, name: true } },
        },
      });
    },
    async findStateById(id) {
      return prisma.session.findUnique({
        where: { id },
        select: { lastSeenAt: true, expiresAt: true },
      });
    },
    async deleteIfExpired(id, now) {
      const result = await prisma.session.deleteMany({
        where: {
          id,
          OR: [
            { expiresAt: { lte: now } },
            { lastSeenAt: { lte: new Date(now.getTime() - SESSION_IDLE_MS) } },
          ],
        },
      });
      return result.count;
    },
    async renew(id, now) {
      const result = await prisma.session.updateMany({
        where: {
          id,
          lastSeenAt: {
            lt: new Date(now.getTime() - SESSION_TOUCH_MS),
            gt: new Date(now.getTime() - SESSION_IDLE_MS),
          },
          expiresAt: { gt: now },
        },
        data: { lastSeenAt: now },
      });
      return result.count;
    },
  };
}

export interface NewSession {
  userId: string;
  tokenHash: string;
  lastSeenAt: Date;
  expiresAt: Date;
}

/** Session writes used by the auth use cases (login and logout). */
export interface SessionRepository {
  /**
   * Creates the new session and removes the session the browser already held (D4(b)), in one
   * transaction: both happen or neither does.
   */
  replaceForLogin(
    created: NewSession,
    replacedTokenHash: string | undefined,
  ): Promise<void>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
}

export function createPrismaSessionRepository(
  prisma: PrismaClient,
): SessionRepository {
  return {
    async replaceForLogin(created, replacedTokenHash) {
      await prisma.$transaction(async (tx) => {
        // The delete runs first so that a failing create has something to roll back: without
        // the transaction a failed create would leave the user with no session at all.
        if (replacedTokenHash !== undefined) {
          await tx.session.deleteMany({
            where: { tokenHash: replacedTokenHash },
          });
        }
        await tx.session.create({ data: created });
      });
    },
    async deleteByTokenHash(tokenHash) {
      await prisma.session.deleteMany({ where: { tokenHash } });
    },
  };
}
