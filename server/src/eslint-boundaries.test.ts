import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// The architecture boundaries are enforced by ESLint; this pins that they fire, including for
// modules that sit in `src/` (their import path is `./api-error.js`, not `../api-error.js`).

const eslint = new ESLint({ cwd: process.cwd() });

async function messages(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((message) => message.ruleId === "@typescript-eslint/no-restricted-imports").map((message) => message.message);
}

describe("import boundaries", () => {
  it("keeps ApiError out of pure modules in src/ and in a feature folder", async () => {
    expect(await messages("src/limits.ts", 'import { ApiError } from "./api-error.js";\nexport const x = ApiError;\n')).toHaveLength(1);
    expect(await messages("src/text.ts", 'import { ApiError } from "./api-error.js";\nexport const x = ApiError;\n')).toHaveLength(1);
    expect(await messages("src/forms/slug.ts", 'import { ApiError } from "../api-error.js";\nexport const x = ApiError;\n')).toHaveLength(1);
  });

  it("keeps ApiError out of services", async () => {
    expect(await messages("src/forms/forms.service.ts", 'import { ApiError } from "../api-error.js";\nexport const x = ApiError;\n')).toHaveLength(1);
  });

  it("keeps Prisma out of routes and services, and repositories out of routes", async () => {
    expect(await messages("src/forms/routes.ts", 'import type { PrismaClient } from "../../generated/prisma/client.js";\nexport type T = PrismaClient;\n')).toHaveLength(1);
    expect(await messages("src/forms/routes.ts", 'import { createPrismaFormsRepository } from "./forms.repository.js";\nexport const x = createPrismaFormsRepository;\n')).toHaveLength(1);
    expect(await messages("src/forms/forms.service.ts", 'import { Prisma } from "../../generated/prisma/client.js";\nexport const x = Prisma;\n')).toHaveLength(1);
  });

  it("allows a service to import a repository interface as a type", async () => {
    expect(await messages("src/forms/forms.service.ts", 'import type { FormsRepository } from "./forms.repository.js";\nexport type T = FormsRepository;\n')).toHaveLength(0);
  });
});
