import { normalizeAccountUsername } from "@/lib/onboarding-state";

export type Account = "gisellemyluv" | "test" | "recruiter";

// Passwords come only from the environment: a default committed here would be public.
function requirePassword(user: Account, envName: string): string {
  const configured = process.env[envName];
  if (!configured) {
    throw new Error(`${envName} is required. Set it in .env.local or in the hosting environment.`);
  }

  const expected = normalizePassword(user, configured);
  // An empty expected password would match every input that also normalizes to empty.
  if (!expected) {
    throw new Error(
      user === "gisellemyluv"
        ? `${envName} must contain at least one digit, because only its digits are compared.`
        : `${envName} must not be blank.`
    );
  }
  return expected;
}

function getCredentials(): Record<Account, string> {
  return {
    gisellemyluv: requirePassword("gisellemyluv", "AUTH_PASSWORD_GISELLEMYLUV"),
    test: requirePassword("test", "AUTH_PASSWORD_TEST"),
    recruiter: requirePassword("recruiter", "AUTH_PASSWORD_RECRUITER"),
  };
}

function normalizePassword(user: Account, rawPassword: string): string {
  if (user === "gisellemyluv") return rawPassword.replace(/\D/g, "");
  return rawPassword.trim();
}

export function validateCredentials(rawUsername: string, rawPassword: string): Account | null {
  const username = normalizeAccountUsername(rawUsername) as Account;
  const credentials = getCredentials();
  if (!Object.hasOwn(credentials, username)) return null;

  const provided = normalizePassword(username, rawPassword);
  if (provided !== credentials[username]) return null;
  return username;
}
