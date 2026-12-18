import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSessionCookieOptions,
  createSessionToken,
  sessionCookieOptions,
  verifySessionToken,
} from "@/lib/auth-session";

const SECRET = "unit-test-session-secret";
// The secret the app used to fall back to. It is public, so it must never verify a session again.
const RETIRED_BUILT_IN_SECRET = "dev-only-cute-cookbook-session-secret";

const encoder = new TextEncoder();
const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;

function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  return Buffer.from(bytes as Uint8Array).toString("base64url");
}

async function sign(secret: string, payload: Record<string, unknown>): Promise<string> {
  const payloadEncoded = base64Url(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadEncoded));
  return `${payloadEncoded}.${base64Url(signature)}`;
}

beforeEach(() => {
  vi.stubEnv("AUTH_SESSION_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("session tokens with AUTH_SESSION_SECRET configured", () => {
  it.each([
    ["gisellemyluv", "owner"],
    ["test", "owner"],
    ["recruiter", "recruiter"],
  ] as const)("round-trips a session for %s as %s", async (username, role) => {
    const token = await createSessionToken(username);

    expect(await verifySessionToken(token)).toEqual({ username, role });
  });

  it("signs with the configured secret", async () => {
    const token = await createSessionToken("test");
    const [payloadEncoded] = token.split(".");
    const payload = JSON.parse(Buffer.from(payloadEncoded, "base64url").toString("utf8"));

    expect(token).toBe(await sign(SECRET, payload));
  });

  it("derives the role from the username when the token carries none", async () => {
    const token = await sign(SECRET, { u: "recruiter", exp: inOneHour() });

    expect(await verifySessionToken(token)).toEqual({ username: "recruiter", role: "recruiter" });
  });

  it("rejects a token signed with the retired built-in secret", async () => {
    const forged = await sign(RETIRED_BUILT_IN_SECRET, { u: "test", r: "owner", exp: inOneHour() });

    expect(await verifySessionToken(forged)).toBeNull();
  });

  it("rejects a token signed with another secret", async () => {
    const forged = await sign("another-secret", { u: "test", r: "owner", exp: inOneHour() });

    expect(await verifySessionToken(forged)).toBeNull();
  });

  it("rejects a payload that was changed after signing", async () => {
    const token = await createSessionToken("recruiter");
    const signature = token.split(".")[1];
    const ownerPayload = base64Url(encoder.encode(JSON.stringify({ u: "test", r: "owner", exp: inOneHour() })));

    expect(await verifySessionToken(`${ownerPayload}.${signature}`)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const expired = await sign(SECRET, { u: "test", r: "owner", exp: Math.floor(Date.now() / 1000) - 1 });

    expect(await verifySessionToken(expired)).toBeNull();
  });

  it.each([
    ["a username", { r: "owner", exp: inOneHour() }],
    ["an expiry", { u: "test", r: "owner" }],
  ])("rejects a correctly signed payload without %s", async (_missing, payload) => {
    expect(await verifySessionToken(await sign(SECRET, payload))).toBeNull();
  });

  it.each(["", "no-separator", ".", "payload-only."])("rejects the malformed token %j", async (token) => {
    expect(await verifySessionToken(token)).toBeNull();
  });
});

describe("session tokens without a usable AUTH_SESSION_SECRET", () => {
  it.each([
    ["development", undefined],
    ["development", ""],
    ["development", "   "],
    ["test", undefined],
    ["production", undefined],
  ] as const)("refuses to sign in %s when the secret is %j", async (nodeEnv, secret) => {
    vi.stubEnv("NODE_ENV", nodeEnv);
    vi.stubEnv("AUTH_SESSION_SECRET", secret);

    await expect(createSessionToken("test")).rejects.toThrow("AUTH_SESSION_SECRET is required");
  });

  it.each([
    ["development", undefined],
    ["development", ""],
    ["development", "   "],
    ["test", undefined],
    ["production", undefined],
  ] as const)(
    "refuses to verify in %s when the secret is %j, rather than trusting a built-in secret",
    async (nodeEnv, secret) => {
      const forged = await sign(RETIRED_BUILT_IN_SECRET, { u: "test", r: "owner", exp: inOneHour() });
      vi.stubEnv("NODE_ENV", nodeEnv);
      vi.stubEnv("AUTH_SESSION_SECRET", secret);

      await expect(verifySessionToken(forged)).rejects.toThrow("AUTH_SESSION_SECRET is required");
    }
  );
});

describe("session cookie options", () => {
  it("keeps the session cookie HTTP-only, same-site, and 30 days long", () => {
    expect(sessionCookieOptions()).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  });

  it("expires the cookie immediately when clearing it", () => {
    expect(clearSessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  });

  it.each([
    ["production", true],
    ["development", false],
  ] as const)("marks cookies secure in %s: %s", (nodeEnv, secure) => {
    vi.stubEnv("NODE_ENV", nodeEnv);

    expect(sessionCookieOptions().secure).toBe(secure);
    expect(clearSessionCookieOptions().secure).toBe(secure);
  });
});
