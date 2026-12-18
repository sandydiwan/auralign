import { AppError } from "./errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type VerifiedIdentity = {
  userId: string;
  authSessionId: string;
  email?: string;
  displayName?: string;
  provider?: string;
};

type AuthVerifier = {
  getClaims: (
    token: string,
  ) => Promise<{ claims: Record<string, unknown> | null; error: unknown | null }>;
  getUser: (token: string) => Promise<{
    userId: string | null;
    email?: string;
    provider?: string;
    userMetadata?: Record<string, unknown>;
    error: unknown | null;
  }>;
};

function profileName(metadata: Record<string, unknown> | undefined) {
  const name = (value: unknown) =>
    typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 160) : "";
  const given = name(metadata?.["given_name"]);
  const family = name(metadata?.["family_name"]);
  return (
    name(metadata?.["full_name"]) ||
    name(metadata?.["name"]) ||
    name([given, family].filter(Boolean).join(" "))
  );
}

/** Verify both the signed/expiring token and its current Auth user record. Never decode JWTs locally. */
export async function verifySupabaseIdentity(
  token: string,
  verifier: AuthVerifier,
): Promise<VerifiedIdentity> {
  if (token.length > 4096 || token.split(".").length !== 3 || /\s/.test(token)) {
    throw new AppError("unauthorized", "Sign in to continue.");
  }

  const [claimsResult, userResult] = await Promise.all([
    verifier.getClaims(token),
    verifier.getUser(token),
  ]).catch(() => {
    throw new AppError("internal_error", "Authentication is temporarily unavailable.");
  });
  for (const error of [claimsResult.error, userResult.error]) {
    if (
      error &&
      typeof error === "object" &&
      (("name" in error && error.name === "AuthRetryableFetchError") ||
        ("status" in error &&
          typeof error.status === "number" &&
          (error.status === 0 || error.status === 429 || error.status >= 500)))
    ) {
      throw new AppError("internal_error", "Authentication is temporarily unavailable.");
    }
  }
  const claims = claimsResult.claims;
  if (claimsResult.error || userResult.error || !claims) {
    throw new AppError("unauthorized", "Sign in to continue.");
  }

  const userId = claims["sub"];
  const authSessionId = claims["session_id"];
  const expiresAt = claims["exp"];
  if (
    typeof userId !== "string" ||
    !UUID.test(userId) ||
    userResult.userId !== userId ||
    typeof authSessionId !== "string" ||
    !UUID.test(authSessionId) ||
    typeof expiresAt !== "number" ||
    expiresAt <= Math.floor(Date.now() / 1000) ||
    claims["role"] !== "authenticated"
  ) {
    throw new AppError("unauthorized", "Sign in to continue.");
  }
  const displayName = profileName(userResult.userMetadata);
  return {
    userId,
    authSessionId,
    ...(userResult.email ? { email: userResult.email } : {}),
    ...(displayName ? { displayName } : {}),
    ...(userResult.provider ? { provider: userResult.provider } : {}),
  };
}
