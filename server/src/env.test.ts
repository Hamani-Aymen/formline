import { describe, expect, it } from "vitest";
import { readEnv, trustProxySetting } from "./env.js";

const DATABASE_URL = "postgresql://unused:unused@localhost:5432/unused";
const CLIENT_ORIGIN = "http://localhost:3000";

describe("readEnv", () => {
  it("applies local defaults", () => {
    const env = readEnv({ DATABASE_URL });
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(3000);
    expect(env.CLIENT_ORIGIN).toBe("http://localhost:4200");
    expect(env.TRUST_PROXY_HOPS).toBe("false");
  });

  it("defaults TRUST_PROXY_HOPS to 1 in production only", () => {
    expect(readEnv({ DATABASE_URL, NODE_ENV: "production", CLIENT_ORIGIN }).TRUST_PROXY_HOPS).toBe("1");
    expect(readEnv({ DATABASE_URL, NODE_ENV: "test" }).TRUST_PROXY_HOPS).toBe("false");
  });

  it("lets an explicit TRUST_PROXY_HOPS win in every environment", () => {
    expect(
      readEnv({ DATABASE_URL, NODE_ENV: "production", CLIENT_ORIGIN, TRUST_PROXY_HOPS: "false" }).TRUST_PROXY_HOPS,
    ).toBe("false");
    expect(readEnv({ DATABASE_URL, NODE_ENV: "development", TRUST_PROXY_HOPS: "2" }).TRUST_PROXY_HOPS).toBe("2");
  });

  it("requires an explicit CLIENT_ORIGIN in production only", () => {
    expect(() => readEnv({ DATABASE_URL, NODE_ENV: "production" })).toThrow("CLIENT_ORIGIN is required in production");
    expect(readEnv({ DATABASE_URL, NODE_ENV: "production", CLIENT_ORIGIN }).CLIENT_ORIGIN).toBe(CLIENT_ORIGIN);
    expect(readEnv({ DATABASE_URL, NODE_ENV: "test" }).CLIENT_ORIGIN).toBe("http://localhost:4200");
  });

  it("coerces PORT and rejects bad values", () => {
    expect(readEnv({ DATABASE_URL, PORT: "10000" }).PORT).toBe(10000);
    expect(() => readEnv({ DATABASE_URL, PORT: "0" })).toThrow();
    expect(() => readEnv({ DATABASE_URL, PORT: "abc" })).toThrow();
    expect(readEnv({ DATABASE_URL, PORT: "65535" }).PORT).toBe(65535);
    expect(() => readEnv({ DATABASE_URL, PORT: "65536" })).toThrow();
    expect(() => readEnv({ DATABASE_URL, PORT: "-1" })).toThrow();
  });

  it("requires DATABASE_URL and a valid CLIENT_ORIGIN and NODE_ENV", () => {
    expect(() => readEnv({})).toThrow();
    expect(() => readEnv({ DATABASE_URL: "" })).toThrow();
    expect(() => readEnv({ DATABASE_URL, CLIENT_ORIGIN: "not a url" })).toThrow();
    expect(() => readEnv({ DATABASE_URL, NODE_ENV: "staging" })).toThrow();
  });

  it("accepts only a bare origin as CLIENT_ORIGIN", () => {
    expect(readEnv({ DATABASE_URL, CLIENT_ORIGIN: "http://localhost:4200" }).CLIENT_ORIGIN).toBe("http://localhost:4200");
    expect(readEnv({ DATABASE_URL, CLIENT_ORIGIN: "https://app.example.com" }).CLIENT_ORIGIN).toBe("https://app.example.com");
    for (const value of [
      "http://localhost:4200/",
      "http://localhost:4200/app",
      "http://localhost:4200?x=1",
      "http://localhost:4200#top",
      "ftp:/nope",
    ]) {
      expect(() => readEnv({ DATABASE_URL, CLIENT_ORIGIN: value }), value).toThrow();
    }
  });

  it("rejects a bad TRUST_PROXY_HOPS when the environment is read", () => {
    expect(() => readEnv({ DATABASE_URL, TRUST_PROXY_HOPS: "abc" })).toThrow("TRUST_PROXY_HOPS must be false or a positive integer");
    expect(() => readEnv({ DATABASE_URL, TRUST_PROXY_HOPS: "" })).toThrow();
    expect(readEnv({ DATABASE_URL, TRUST_PROXY_HOPS: "2" }).TRUST_PROXY_HOPS).toBe("2");
  });
});

describe("trustProxySetting", () => {
  it("maps false and 0 to false", () => {
    expect(trustProxySetting("false")).toBe(false);
    expect(trustProxySetting("0")).toBe(false);
  });

  it("maps positive integers to a hop count", () => {
    expect(trustProxySetting("1")).toBe(1);
    expect(trustProxySetting("3")).toBe(3);
  });

  it("rejects everything else", () => {
    const beyondSafeInteger = "9".repeat(400);
    for (const value of ["", "true", "-1", "1.5", "abc", " 1", "01", "9007199254740993", beyondSafeInteger]) {
      expect(() => trustProxySetting(value), `value ${JSON.stringify(value)}`).toThrow(
        "TRUST_PROXY_HOPS must be false or a positive integer",
      );
    }
  });
});
