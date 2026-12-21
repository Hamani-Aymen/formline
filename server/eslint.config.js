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
            { name: "../api-error.js", message: "Services return results; the route layer builds the ApiError." },
          ],
          patterns: [{ group: PERSISTENCE_PATTERNS, message: "Services use repository interfaces, not Prisma." }],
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
);
