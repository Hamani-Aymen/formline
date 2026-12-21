import { randomUUID } from "node:crypto";
import { resolve as resolvePath } from "node:path";
import { createApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { readEnv } from "./env.js";
import { hashPassword } from "./password.js";
import { requireBuiltClient } from "./static-dir.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = readEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
// Plan 5.4: the dummy hash for unknown emails is computed once, before the server accepts traffic.
// If hashing is broken the process fails to start instead of failing per request.
const dummyHash = await hashPassword(randomUUID());
// The built Angular app sits next to the server in the production image (see the Dockerfile).
const staticDir = env.NODE_ENV === "production" ? requireBuiltClient(resolvePath(process.cwd(), "client")) : undefined;
const app = createApp(prisma, env, staticDir === undefined ? { dummyHash } : { dummyHash, staticDir });

// Express 5 passes listen errors (for example EADDRINUSE) to this callback.
const server = app.listen(env.PORT, (error?: Error) => {
  if (error) {
    console.error(`Formline server failed to listen on ${env.PORT}: ${error.name}`);
    process.exit(1);
  }
  console.log(`Formline server listening on ${env.PORT}`);
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  const forceExit = setTimeout(() => {
    console.error("Formline server shutdown timed out");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  try {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
    await prisma.$disconnect();
  } catch (error) {
    console.error(`Formline server shutdown failed: ${error instanceof Error ? error.name : typeof error}`);
    process.exitCode = 1;
  }
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
