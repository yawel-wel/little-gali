import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { getCustomerAccountConfig } from "./config";

/** Logged-in customer. Encrypted, httpOnly. */
export const CUSTOMER_SESSION_COOKIE = "lg_customer";
/** Short-lived state for one login attempt (state, nonce, PKCE verifier, returnTo). */
export const CUSTOMER_AUTH_COOKIE = "lg_customer_auth";

export const CUSTOMER_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const CUSTOMER_AUTH_MAX_AGE_SECONDS = 15 * 60;

export type CustomerSession = {
  /** Shopify customer id (id_token `sub`). */
  sub: string;
  email?: string;
  /** Needed to log out of Shopify too (id_token_hint). */
  idToken: string;
  /** Unix seconds. */
  loggedInAt: number;
};

export type CustomerAuthState = {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  createdAt: number;
};

function keyFromSecret(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}

export function encryptJson(value: unknown, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFromSecret(secret), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptJson<T>(token: string | undefined, secret: string): T | null {
  if (!token) return null;
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", keyFromSecret(secret), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function customerCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

function isValidSession(value: CustomerSession | null): value is CustomerSession {
  if (!value || typeof value.sub !== "string" || !value.sub) return false;
  if (typeof value.loggedInAt !== "number") return false;
  const ageSeconds = Date.now() / 1000 - value.loggedInAt;
  return ageSeconds >= 0 && ageSeconds < CUSTOMER_SESSION_MAX_AGE_SECONDS;
}

/** The logged-in customer, or null (logged out, expired, or login not configured). */
export async function getCustomerSession(): Promise<CustomerSession | null> {
  const config = getCustomerAccountConfig();
  if (!config) return null;
  const store = await cookies();
  const session = decryptJson<CustomerSession>(
    store.get(CUSTOMER_SESSION_COOKIE)?.value,
    config.sessionSecret,
  );
  return isValidSession(session) ? session : null;
}

/** Only same-site paths, so the login can't be used to redirect elsewhere. */
export function sanitizeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  return value;
}

/** Decode a JWT payload without verifying (token came straight from Shopify's token endpoint). */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
}
