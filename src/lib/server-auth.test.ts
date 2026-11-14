import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { validateCredentials } from "@/lib/server-auth";

const PASSWORDS = {
  AUTH_PASSWORD_GISELLEMYLUV: "4815-1623",
  AUTH_PASSWORD_TEST: "unit-test-owner-password",
  AUTH_PASSWORD_RECRUITER: "unit-test-recruiter-password",
} as const;

const PASSWORD_ENV_NAMES = Object.keys(PASSWORDS) as (keyof typeof PASSWORDS)[];

beforeEach(() => {
  for (const name of PASSWORD_ENV_NAMES) vi.stubEnv(name, PASSWORDS[name]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("validateCredentials with every password configured", () => {
  it.each([
    ["gisellemyluv", "48151623"],
    ["test", "unit-test-owner-password"],
    ["recruiter", "unit-test-recruiter-password"],
  ] as const)("accepts the configured password for %s", (username, password) => {
    expect(validateCredentials(username, password)).toBe(username);
  });

  it.each(["  Test ", "TEST", "test"])("normalizes the username %j", (username) => {
    expect(validateCredentials(username, "unit-test-owner-password")).toBe("test");
  });

  it("maps the legacy giselle username to gisellemyluv", () => {
    expect(validateCredentials("Giselle", "48151623")).toBe("gisellemyluv");
  });

  it.each(["4815/1623", " 4815 1623 ", "4815-1623"])(
    "compares only the digits of the gisellemyluv password %j",
    (password) => {
      expect(validateCredentials("gisellemyluv", password)).toBe("gisellemyluv");
    }
  );

  it("ignores surrounding whitespace in the other accounts' passwords", () => {
    expect(validateCredentials("recruiter", "  unit-test-recruiter-password ")).toBe("recruiter");
  });

  it.each([
    ["gisellemyluv", "48151624"],
    ["gisellemyluv", "4815162"],
    ["gisellemyluv", ""],
    ["gisellemyluv", "no digits"],
    ["test", "unit-test-recruiter-password"],
    ["test", "Unit-Test-Owner-Password"],
    ["test", ""],
    ["recruiter", "unit-test-owner-password"],
    ["recruiter", "   "],
  ] as const)("rejects the wrong password for %s: %j", (username, password) => {
    expect(validateCredentials(username, password)).toBeNull();
  });

  it.each([
    ["gisellemyluv", "01092026"],
    ["test", "test"],
    ["recruiter", "recruiter"],
  ] as const)("rejects the retired built-in password for %s", (username, password) => {
    expect(validateCredentials(username, password)).toBeNull();
  });

  it.each(["", "nobody", "constructor", "__proto__", "toString", "hasOwnProperty"])(
    "rejects the unknown username %j",
    (username) => {
      for (const password of ["", ...Object.values(PASSWORDS)]) {
        expect(validateCredentials(username, password)).toBeNull();
      }
    }
  );
});

describe("validateCredentials without a usable password", () => {
  it.each(
    PASSWORD_ENV_NAMES.flatMap((name) => [
      [name, undefined],
      [name, ""],
    ] as const)
  )("refuses every login when %s is %j, even outside production", (name, value) => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv(name, value);

    for (const [username, password] of [
      ["gisellemyluv", "01092026"],
      ["test", "test"],
      ["recruiter", "recruiter"],
      ["test", PASSWORDS.AUTH_PASSWORD_TEST],
    ]) {
      expect(() => validateCredentials(username, password)).toThrow(`${name} is required`);
    }
  });

  it.each(PASSWORD_ENV_NAMES)("still refuses a missing %s in production", (name) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(name, undefined);

    expect(() => validateCredentials("test", PASSWORDS.AUTH_PASSWORD_TEST)).toThrow(`${name} is required`);
  });

  it.each(["no-digits-here", "   ", "/"])(
    "refuses a gisellemyluv password with no digits (%j) instead of matching every digit-free input",
    (configured) => {
      vi.stubEnv("AUTH_PASSWORD_GISELLEMYLUV", configured);

      for (const password of ["", "anything", configured]) {
        expect(() => validateCredentials("gisellemyluv", password)).toThrow(
          "AUTH_PASSWORD_GISELLEMYLUV must contain at least one digit"
        );
      }
    }
  );

  it.each(["AUTH_PASSWORD_TEST", "AUTH_PASSWORD_RECRUITER"] as const)(
    "refuses a blank %s instead of matching a blank input",
    (name) => {
      vi.stubEnv(name, "   ");
      const username = name === "AUTH_PASSWORD_TEST" ? "test" : "recruiter";

      for (const password of ["", "   "]) {
        expect(() => validateCredentials(username, password)).toThrow(`${name} must not be blank`);
      }
    }
  );

  it("does not echo a configured value in the error", () => {
    vi.stubEnv("AUTH_PASSWORD_GISELLEMYLUV", "no-digits-here");

    let message = "";
    try {
      validateCredentials("test", PASSWORDS.AUTH_PASSWORD_TEST);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain("AUTH_PASSWORD_GISELLEMYLUV");
    for (const value of ["no-digits-here", ...Object.values(PASSWORDS)]) {
      expect(message).not.toContain(value);
    }
  });
});
