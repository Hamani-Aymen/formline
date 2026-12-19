import { createApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { readEnv } from "./env.js";

const env = readEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const app = createApp(prisma, env);

const server = app.listen(env.PORT, () => {
  console.log(`Formline server listening on ${env.PORT}`);
});

async function shutdown(): Promise<void> {
  server.close();
  await prisma.$disconnect();
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
