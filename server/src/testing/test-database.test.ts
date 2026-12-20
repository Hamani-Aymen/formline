import { describe, expect, it } from "vitest";
import { readTestEnv, requireTestDatabaseUrl } from "./test-database.js";

const TEST_URL = "postgresql://formline:formline@localhost:5432/formline_test";

describe("test database guard", () => {
  it("accepts a database named formline_test", () => {
    expect(requireTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL })).toBe(TEST_URL);
  });

  it("refuses when TEST_DATABASE_URL is missing or empty", () => {
    expect(() => requireTestDatabaseUrl({})).toThrow(/TEST_DATABASE_URL is not set/u);
    expect(() => requireTestDatabaseUrl({ TEST_DATABASE_URL: "" })).toThrow(/TEST_DATABASE_URL is not set/u);
  });

  it("refuses the development database and look-alike names", () => {
    for (const name of ["formline", "formline_test2", "formline_tests", "Formline_Test", "postgres"]) {
      expect(() =>
        requireTestDatabaseUrl({ TEST_DATABASE_URL: `postgresql://formline:formline@localhost:5432/${name}` }),
      ).toThrow(/must be named "formline_test"/u);
    }
  });

  it("accepts loopback hosts only", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      const url = `postgresql://formline:formline@${host}:5432/formline_test`;
      expect(requireTestDatabaseUrl({ TEST_DATABASE_URL: url })).toBe(url);
    }
    for (const host of ["db.example.com", "10.0.0.5", "db", "localhost.evil.test", "192.168.1.10"]) {
      expect(() =>
        requireTestDatabaseUrl({ TEST_DATABASE_URL: `postgresql://formline:formline@${host}:5432/formline_test` }),
      ).toThrow(/loopback host/u);
    }
  });

  it("accepts only postgres URL schemes", () => {
    expect(() =>
      requireTestDatabaseUrl({ TEST_DATABASE_URL: "mysql://formline:formline@localhost:3306/formline_test" }),
    ).toThrow(/postgresql:\/\//u);
    expect(
      requireTestDatabaseUrl({ TEST_DATABASE_URL: "postgres://formline:formline@localhost:5432/formline_test" }),
    ).toContain("formline_test");
  });

  it("never echoes credentials in a refusal", () => {
    const secret = "s3cr3t-password";
    try {
      requireTestDatabaseUrl({ TEST_DATABASE_URL: `postgresql://formline:${secret}@db.example.com:5432/formline_test` });
      throw new Error("expected a refusal");
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });

  it("does not let CI or DATABASE_URL bypass the guard", () => {
    expect(() =>
      requireTestDatabaseUrl({
        CI: "true",
        DATABASE_URL: TEST_URL,
        TEST_DATABASE_URL: "postgresql://formline:formline@localhost:5432/formline",
      }),
    ).toThrow(/must be named "formline_test"/u);
    expect(() => requireTestDatabaseUrl({ CI: "true", DATABASE_URL: TEST_URL })).toThrow(
      /TEST_DATABASE_URL is not set/u,
    );
  });

  it("refuses an unparsable URL without echoing it", () => {
    expect(() => requireTestDatabaseUrl({ TEST_DATABASE_URL: "not a url" })).toThrow(
      "Refusing to run tests: TEST_DATABASE_URL is not a valid URL.",
    );
  });

  it("builds a test env that targets only the test database", () => {
    const env = readTestEnv({
      DATABASE_URL: "postgresql://formline:formline@localhost:5432/formline",
      TEST_DATABASE_URL: TEST_URL,
      NODE_ENV: "production",
    });
    expect(env.DATABASE_URL).toBe(TEST_URL);
    expect(env.NODE_ENV).toBe("test");
  });
});
