import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const AUTH_PATHS = [
  { name: "argon2", message: "Hashing goes through src/password.ts." },
  {
    name: "../password.js",
    importNames: ["isLockedFormatHash"],
    message: "Only the demo seed inspects stored hash formats.",
  },
];

const PERSISTENCE_PATTERNS = ["**/generated/prisma/**", "@prisma/**"];

export default tseslint.config(
  {
    ignores: ["dist/**", "generated/**", "node_modules/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  // Architecture boundaries for the auth module (docs/ai/M1-module-3-remediation-plan.md, R-D1,
  // Option B). Flat config replaces a rule's options per file, so each block below is complete.
  {
    files: ["src/auth/**/*.ts"],
    ignores: ["src/auth/**/*.test.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: AUTH_PATHS }],
    },
  },
  {
    // Use cases and pure rules: no HTTP types, no `ApiError`, no persistence.
    files: ["src/auth/auth.service.ts", "src/auth/password-policy.ts", "src/auth/session.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...AUTH_PATHS,
            { name: "express", message: "Services and rules know nothing about HTTP." },
          ],
          patterns: [
            { group: ["**/api-error.js"], message: "Services return results; the route layer builds the ApiError." },{ group: PERSISTENCE_PATTERNS, message: "Services use repository interfaces, not Prisma." }],
        },
      ],
    },
  },
  {
    // Routes are HTTP only: no persistence.
    files: ["src/auth/routes.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: AUTH_PATHS,
          patterns: [{ group: PERSISTENCE_PATTERNS, message: "Routes call the auth service, not Prisma." }],
        },
      ],
    },
  },
  // Forms, public forms and responses (docs/ai/M2-M3-plan.md, section 3). Same split as auth:
  // routes are HTTP only, services hold the rules, repositories are the only Prisma users, and
  // pure modules know nothing about any of them.
  {
    files: ["src/forms/routes.ts", "src/public-forms/routes.ts", "src/responses/routes.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: PERSISTENCE_PATTERNS, message: "Routes call a service, not Prisma." },
            { group: ["**/*.repository.js"], message: "Routes call a service, not a repository." },
          ],
        },
      ],
    },
  },
  {
    files: ["src/forms/forms.service.ts", "src/public-forms/public-forms.service.ts", "src/responses/responses.service.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "express", message: "Services know nothing about HTTP." },
          ],
          patterns: [
            { group: ["**/api-error.js"], message: "Services return results; the route layer builds the ApiError." },
            { group: PERSISTENCE_PATTERNS, message: "Services use repository interfaces, not Prisma." },
            { group: ["**/*.repository.js"], allowTypeImports: true, message: "Services depend on a repository's interface only (type import)." },
          ],
        },
      ],
    },
  },
  {
    files: [
      "src/field-types.ts",
      "src/field-snapshot.ts",
      "src/limits.ts",
      "src/text.ts",
      "src/forms/slug.ts",
      "src/forms/publish-checks.ts",
      "src/forms/schemas.ts",
      "src/forms/types.ts",
      "src/public-forms/answer-validation.ts",
      "src/public-forms/schemas.ts",
      "src/public-forms/types.ts",
      "src/responses/columns.ts",
      "src/responses/csv.ts",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "express", message: "Pure modules know nothing about HTTP." },
          ],
          patterns: [
            { group: ["**/api-error.js"], message: "Pure modules return values; the route layer builds the ApiError." },
            { group: PERSISTENCE_PATTERNS, message: "Pure modules know nothing about persistence." },
            { group: ["**/*.repository.js"], message: "Pure modules know nothing about repositories." },
          ],
        },
      ],
    },
  },
);
