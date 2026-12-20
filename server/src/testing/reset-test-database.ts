import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { requireTestDatabaseUrl } from "./test-database.js";

// Destructive: drops and recreates the schema of the test database only.
// The same guard as the tests (name formline_test, loopback host) runs first.
const databaseUrl = requireTestDatabaseUrl();

// Run the installed Prisma CLI with the current Node binary: no shell, no npx lookup.
const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");

const result = spawnSync(process.execPath, [prismaCli, "migrate", "reset", "--force"], {
  env: { ...process.env, DATABASE_URL: databaseUrl },
  stdio: "inherit",
});

if (result.error) {
  console.error(`Could not run the Prisma CLI: ${result.error.name}`);
  process.exit(1);
}

if (result.signal) {
  console.error(`Prisma CLI was terminated by ${result.signal}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
