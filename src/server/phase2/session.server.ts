import { getCookie, setCookie } from "@tanstack/react-start/server";
import { callPhase2Function } from "./database.server";
import { AppError } from "./errors";
import { ensureProfile } from "./profile.server";

const DEV_COOKIE = "auralign_app_session";
const PROD_COOKIE = "__Host-auralign_app_session";
const ANONYMOUS_MAX_AGE = 60 * 60 * 24;
const AUTHENTICATED_MAX_AGE = 60 * 60 * 24;
const bytesToHex = (bytes: Uint8Array) =>
  [...bytes].map((v) => v.toString(16).padStart(2, "0")).join("");

export function applicationSessionCookieName() {
  return process.env["NODE_ENV"] === "production" ? PROD_COOKIE : DEV_COOKIE;
}

export function applicationSessionCookieOptions(
  maxAge: number,
  production = process.env["NODE_ENV"] === "production",
) {
  return { httpOnly: true, secure: production, sameSite: "lax" as const, path: "/", maxAge };
}

export async function hashApplicationCredential(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function newCredential() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function setCredential(value: string, maxAge: number) {
  setCookie(applicationSessionCookieName(), value, applicationSessionCookieOptions(maxAge));
}

function clearCredential() {
  setCookie(applicationSessionCookieName(), "", applicationSessionCookieOptions(0));
}

export function readApplicationCredential() {
  return getCookie(applicationSessionCookieName()) ?? null;
}

export async function createAnonymousApplicationSession(
  ipHash: string | null = null,
  userAgent: string | null = null,
) {
  const credential = newCredential();
  const sessionId = await callPhase2Function<string>("create_application_session", {
    p_user_id: null,
    p_auth_session_id: null,
    p_token_hash: await hashApplicationCredential(credential),
    p_ip_hash: ipHash,
    p_user_agent: userAgent?.slice(0, 512) ?? null,
  });
  setCredential(credential, ANONYMOUS_MAX_AGE);
  return { sessionId };
}

export function isInvalidApplicationSession(error: unknown) {
  return (
    error instanceof AppError && (error.code === "unauthorized" || error.code === "expired_session")
  );
}

/** Return an existing valid anonymous session or create a fresh 24-hour one. */
export async function ensureAnonymousApplicationSession() {
  if (readApplicationCredential()) {
    try {
      const [session] = await validateApplicationSession(null, null);
      if (!session)
        throw new AppError("expired_session", "Your application session has expired. Start again.");
      setCredential(readApplicationCredential()!, ANONYMOUS_MAX_AGE);
      return { sessionId: session.session_id, created: false };
    } catch (error) {
      if (!isInvalidApplicationSession(error)) throw error;
      clearCredential();
    }
  }
  return { ...(await createAnonymousApplicationSession()), created: true };
}

/** Rotate an anonymous credential only after identity and Auth session claims were verified server-side. */
export async function bindApplicationSession(userId: string, authSessionId: string) {
  if (!userId || !authSessionId) throw new AppError("unauthorized", "Sign in to continue.");
  const oldCredential = readApplicationCredential();
  if (!oldCredential)
    throw new AppError("expired_session", "Your application session has expired. Start again.");
  const nextCredential = newCredential();
  const sessionId = await callPhase2Function<string>("bind_authenticated_session", {
    p_old_token_hash: await hashApplicationCredential(oldCredential),
    p_new_token_hash: await hashApplicationCredential(nextCredential),
    p_user_id: userId,
    p_auth_session_id: authSessionId,
  });
  setCredential(nextCredential, AUTHENTICATED_MAX_AGE);
  return { sessionId };
}

/** Establish an authenticated app session, rotating an owned anonymous session when one exists. */
export async function ensureAuthenticatedApplicationSession(
  userId: string,
  authSessionId: string,
  displayName?: string,
) {
  await ensureProfile(userId, displayName);
  const credential = readApplicationCredential();
  if (credential) {
    try {
      const [existing] = await validateApplicationSession(userId, authSessionId);
      if (!existing)
        throw new AppError("expired_session", "Your application session has expired. Start again.");
      setCredential(credential, AUTHENTICATED_MAX_AGE);
      return { sessionId: existing.session_id, rotated: false };
    } catch (error) {
      if (!isInvalidApplicationSession(error)) throw error;
    }

    try {
      await validateApplicationSession(null, null);
      const bound = await bindApplicationSession(userId, authSessionId);
      return { ...bound, rotated: true };
    } catch (error) {
      if (!isInvalidApplicationSession(error)) throw error;
    }

    await revokeApplicationSession();
  }

  const nextCredential = newCredential();
  const sessionId = await callPhase2Function<string>("create_application_session", {
    p_user_id: userId,
    p_auth_session_id: authSessionId,
    p_token_hash: await hashApplicationCredential(nextCredential),
    p_ip_hash: null,
    p_user_agent: null,
  });
  setCredential(nextCredential, AUTHENTICATED_MAX_AGE);
  return { sessionId, rotated: Boolean(credential) };
}

export async function validateApplicationSession(
  expectedUserId: string | null,
  expectedAuthSessionId: string | null,
) {
  if ((expectedUserId === null) !== (expectedAuthSessionId === null)) {
    throw new AppError("unauthorized", "Sign in to continue.");
  }
  const credential = readApplicationCredential();
  if (!credential)
    throw new AppError("expired_session", "Your application session has expired. Start again.");
  const result = await callPhase2Function<
    Array<{
      session_id: string;
      user_id: string | null;
      auth_session_id: string | null;
      expires_at: string;
    }>
  >("validate_application_session", {
    p_token_hash: await hashApplicationCredential(credential),
    p_expected_user_id: expectedUserId,
    p_expected_auth_session_id: expectedAuthSessionId,
  });
  if (!result[0])
    throw new AppError("expired_session", "Your application session has expired. Start again.");
  if (expectedUserId) setCredential(credential, AUTHENTICATED_MAX_AGE);
  return result;
}

export async function revokeApplicationSession() {
  const credential = readApplicationCredential();
  if (!credential) {
    clearCredential();
    return "missing_credentials" as const;
  }
  try {
    const revoked = await callPhase2Function<boolean>("revoke_application_session", {
      p_token_hash: await hashApplicationCredential(credential),
    });
    if (revoked === true) return "revoked" as const;
    // False means no matching unrevoked row was updated. It does not prove
    // that the credential belonged to a previously revoked session.
    if (revoked === false) return "no_active_match" as const;
    throw new AppError("internal_error", "Could not confirm application session revocation.");
  } finally {
    clearCredential();
  }
}
