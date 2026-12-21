import { createPrismaClient } from "../src/db.js";
import { readEnv } from "../src/env.js";
import { SeedIntegrityError, SeedSettingsError, SeedStaleStateError } from "../src/seed/errors.js";
import { runSeed } from "../src/seed/run-seed.js";

// Thin entry (`npm run seed`). Logic lives in src/seed so it is typechecked, linted and tested.
// Neither the demo password nor any stored hash is ever printed.
async function main(): Promise<void> {
  const env = readEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    const result = await runSeed(prisma);
    console.log(
      `Seed complete: userCreated=${result.userCreated} passwordReplaced=${result.passwordReplaced} attempts=${result.attempts}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  if (error instanceof SeedIntegrityError || error instanceof SeedSettingsError || error instanceof SeedStaleStateError) {
    // Messages of these classes are written by the seed and never contain secrets.
    console.error(`Seed failed: ${error.name}: ${error.message}`);
  } else {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
    const name = error instanceof Error ? error.name : typeof error;
    console.error(`Seed failed: ${name}${code === undefined ? "" : ` (${code})`}`);
  }
  process.exitCode = 1;
});
