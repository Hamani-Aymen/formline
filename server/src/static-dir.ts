import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Production serves the built Angular app from `staticDir`. Without `index.html` every page
 * would answer 404, so startup stops instead of running without a client.
 */
export function requireBuiltClient(staticDir: string): string {
  if (!existsSync(join(staticDir, "index.html"))) {
    throw new Error(`Client build not found: ${join(staticDir, "index.html")} is missing. Build the client first.`);
  }
  return staticDir;
}
