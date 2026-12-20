import { spawnSync } from "node:child_process";
import { requireTestDatabaseUrl } from "./test-database.js";

// Destructive: drops and recreates the schema of the test database only.
// The same guard as the tests (name formline_test, loopback host) runs first.
const databaseUrl = requireTestDatabaseUrl();

const result = spawnSync("npx", ["prisma", "migrate", "reset", "--force"], {
  env: { ...process.env, DATABASE_URL: databaseUrl },
  stdio: "inherit",
  shell: true,
});

process.exit(result.status ?? 1);
