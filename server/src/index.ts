import { createApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { readEnv } from "./env.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = readEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const app = createApp(prisma, env);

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
