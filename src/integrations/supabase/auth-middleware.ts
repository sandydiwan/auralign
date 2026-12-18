import { createMiddleware } from "@tanstack/react-start";
import { AppError } from "@/lib/app-error";
import type { VerifiedIdentity } from "@/server/phase2/identity.server";

/** Reads only the bearer supplied by Supabase's client middleware; no body, query, cookie, or local JWT decoding fallback. */
export async function getVerifiedIdentity(): Promise<VerifiedIdentity | null> {
  const { getVerifiedIdentity: verify } = await import("./auth-identity.server");
  return verify();
}

/** Server-only Auth context for endpoints that support both anonymous and signed-in users. */
export const optionalSupabaseIdentity = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const { getVerifiedIdentity: verify } = await import("./auth-identity.server");
    const identity = await verify();
    return next({ context: { identity } });
  },
);

/** Verify Supabase identity; an application session is intentionally established by a separate bootstrap call. */
export const requireSupabaseIdentity = createMiddleware({ type: "function" })
  .middleware([optionalSupabaseIdentity])
  .server(async ({ context, next }) => {
    if (!context.identity) throw new AppError("unauthorized", "Sign in to continue.");
    return next({
      context: {
        userId: context.identity.userId,
        authSessionId: context.identity.authSessionId,
        displayName: context.identity.displayName,
        provider: context.identity.provider,
      },
    });
  });

/** Require a current Supabase identity plus the matching, unexpired application session. */
export const requireSupabaseAuth = createMiddleware({ type: "function" })
  .middleware([requireSupabaseIdentity])
  .server(async ({ context, next }) => {
    const { validateApplicationSession } = await import("@/server/phase2/session.server");
    const [session] = await validateApplicationSession(context.userId, context.authSessionId);
    return next({ context: { appSession: session } });
  });
