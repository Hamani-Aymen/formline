import type { PrismaClient } from "../../generated/prisma/client.js";

export interface UserRecord {
  id: string;
  email: string;
  name: string;
}

export interface UserWithHash extends UserRecord {
  passwordHash: string;
}

export interface NewUserWithSession {
  email: string;
  name: string;
  passwordHash: string;
  session: { tokenHash: string; lastSeenAt: Date; expiresAt: Date };
}

export type CreateUserResult =
  | { kind: "created"; user: UserRecord }
  | { kind: "email-taken" };

export interface UserRepository {
  findByEmail(email: string): Promise<UserWithHash | null>;
  /** One atomic write: the user and the first session exist together or not at all. */
  createWithSession(input: NewUserWithSession): Promise<CreateUserResult>;
}

export function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  if (code === "P2002" || code === "23505") {
    return true;
  }
  const cause = (err as { cause?: unknown }).cause;
  return cause !== undefined && cause !== err && isUniqueViolation(cause);
}

export function createPrismaUserRepository(
  prisma: PrismaClient,
): UserRepository {
  return {
    async findByEmail(email) {
      return prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, name: true, passwordHash: true },
      });
    },
    async createWithSession(input) {
      try {
        const user = await prisma.user.create({
          data: {
            email: input.email,
            name: input.name,
            passwordHash: input.passwordHash,
            sessions: { create: input.session },
          },
          select: { id: true, email: true, name: true },
        });
        return { kind: "created", user };
      } catch (err) {
        // Only a taken email is a 409. Any other unique violation is not the caller's mistake:
        // it stays an error (500). The constraint is checked by looking the email up, which does
        // not depend on the shape of the driver's error metadata.
        if (
          isUniqueViolation(err) &&
          (await prisma.user.findUnique({
            where: { email: input.email },
            select: { id: true },
          })) !== null
        ) {
          return { kind: "email-taken" };
        }
        throw err;
      }
    },
  };
}
