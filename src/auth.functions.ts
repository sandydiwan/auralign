import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./integrations/supabase/types";
import { requireSupabaseIdentity } from "./integrations/supabase/auth-middleware";

export const establishAuthenticatedApplicationSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseIdentity])
  .handler(async ({ context }) => {
    const { ensureAuthenticatedApplicationSession } =
      await import("./server/phase2/session.server");
    return ensureAuthenticatedApplicationSession(
      context.userId,
      context.authSessionId,
      context.displayName,
    );
  });

/** Revoke the app cookie's DB session and this Supabase Auth session. The browser clears its local session after this returns. */
export const signOutApplicationSession = createServerFn({ method: "POST" }).handler(async () => {
  const { revokeApplicationSession } = await import("./server/phase2/session.server");
  const request = getRequest();
  const authorization = request?.headers.get("authorization") ?? "";
  const match = /^Bearer ([^ ]+)$/.exec(authorization);
  const revokeAuth = async () => {
    if (!match?.[1]) return "missing_credentials" as const;
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) return "failed" as const;
    const auth = createClient<Database>(url, key, {
      auth: {
        storage: undefined,
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    // This server client has no stored session. Revoke the supplied bearer explicitly.
    const { error } = await auth.auth.admin.signOut(match[1], "local");
    if (!error) return "revoked" as const;
    if (error.status === 403 && error.code === "session_not_found") return "already_ended" as const;
    console.warn("Auth session revocation failed", { status: error.status });
    return "failed" as const;
  };
  const [application, auth] = await Promise.allSettled([revokeApplicationSession(), revokeAuth()]);
  if (application.status === "rejected") console.warn("Application session revocation failed");
  if (auth.status === "rejected") console.warn("Auth session revocation request failed");
  setResponseHeader("Clear-Site-Data", '"cookies"');
  return {
    application: application.status === "fulfilled" ? application.value : ("failed" as const),
    auth: auth.status === "fulfilled" ? auth.value : ("failed" as const),
  };
});
