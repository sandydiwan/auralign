import { AppError } from "./errors";
import { phase2 } from "./operations.server";
import { getVerifiedIdentity } from "../../integrations/supabase/auth-identity.server";
import { validateApplicationSession } from "./session.server";
import type { VerifiedIdentity } from "./identity.server";

export type RequestSecurityContext = {
  identity: VerifiedIdentity | null;
  applicationSession: {
    session_id: string;
    user_id: string | null;
    auth_session_id: string | null;
    expires_at: string;
  };
};

/** Resolve identity only from a verified Supabase bearer, then bind it to the HttpOnly app-session cookie. */
export async function createRequestSecurityContext(): Promise<RequestSecurityContext> {
  const identity = await getVerifiedIdentity();
  const [applicationSession] = await validateApplicationSession(
    identity?.userId ?? null,
    identity?.authSessionId ?? null,
  );
  if (!applicationSession)
    throw new AppError("expired_session", "Your application session has expired. Start again.");
  return { identity, applicationSession };
}

export function requireAuthenticatedUser(context: RequestSecurityContext): VerifiedIdentity {
  if (
    !context.identity ||
    context.applicationSession.user_id !== context.identity.userId ||
    context.applicationSession.auth_session_id !== context.identity.authSessionId
  ) {
    throw new AppError("unauthorized", "Sign in to continue.");
  }
  return context.identity;
}

export function requireApplicationSession(context: RequestSecurityContext) {
  return context.applicationSession;
}

export function requireResourceOwnership(
  identity: VerifiedIdentity,
  resourceOwnerId: string | null | undefined,
) {
  if (!resourceOwnerId || resourceOwnerId !== identity.userId) {
    throw new AppError("forbidden", "The requested record is unavailable.");
  }
}

export async function requireActiveSubscription(identity: VerifiedIdentity) {
  const [entitlement] = await phase2.checkEntitlement(identity.userId);
  if (!entitlement?.eligible)
    throw new AppError("subscription_required", "An active trial or subscription is required.");
  return entitlement;
}
