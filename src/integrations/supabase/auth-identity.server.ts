import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { verifySupabaseIdentity, type VerifiedIdentity } from "../../server/phase2/identity.server";
import { AppError } from "@/lib/app-error";
import { callPhase2Function } from "../../server/phase2/database.server";

function publicSupabaseConfig() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key)
    throw new AppError("internal_error", "Authentication is temporarily unavailable.");
  try {
    const parsed = new URL(url);
    const local = ["localhost", "127.0.0.1", "::1"].includes(
      parsed.hostname.replace(/^\[|\]$/g, ""),
    );
    if (
      (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) ||
      parsed.username ||
      parsed.password
    )
      throw new Error();
  } catch {
    throw new AppError("internal_error", "Authentication is temporarily unavailable.");
  }
  return { url, key };
}

/** Reads only the supported Supabase bearer transport and verifies both JWT and live user. */
export async function getVerifiedIdentity(): Promise<VerifiedIdentity | null> {
  const header = getRequest()?.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer ([^ ]+)$/.exec(header);
  if (!match?.[1]) throw new AppError("unauthorized", "Sign in to continue.");
  const { url, key } = publicSupabaseConfig();
  const supabase = createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${match[1]}` } },
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const identity = await verifySupabaseIdentity(match[1], {
    getClaims: async (jwt) => {
      const { data, error } = await supabase.auth.getClaims(jwt);
      return { claims: (data?.claims as Record<string, unknown> | undefined) ?? null, error };
    },
    getUser: async (jwt) => {
      const { data, error } = await supabase.auth.getUser(jwt);
      const provider = data.user?.app_metadata?.["provider"];
      return {
        userId: data.user?.id ?? null,
        ...(data.user?.email ? { email: data.user.email } : {}),
        ...(typeof provider === "string" ? { provider } : {}),
        ...(data.user?.user_metadata ? { userMetadata: data.user.user_metadata } : {}),
        error,
      };
    },
  });
  if (!identity) return null;
  const active = await callPhase2Function<boolean>("is_authenticated_session_active", {
    p_user_id: identity.userId,
    p_auth_session_id: identity.authSessionId,
  });
  if (!active) throw new AppError("unauthorized", "Sign in to continue.");
  return identity;
}
