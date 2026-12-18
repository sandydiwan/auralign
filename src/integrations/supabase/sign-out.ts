import { signOutApplicationSession } from "../../auth.functions";
import { supabase } from "./client";

async function clearBrowserSession() {
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (!error) return true;
  } catch {
    // The SDK can clear local storage before a logout request fails.
  }
  try {
    const { data, error } = await supabase.auth.getSession();
    return !error && data.session === null;
  } catch {
    return false;
  }
}

export async function signOutCurrentBrowser() {
  const server = await signOutApplicationSession().catch(() => null);
  const browserSignedOut = await clearBrowserSession();
  if (browserSignedOut && typeof window !== "undefined") {
    for (const storage of ["localStorage", "sessionStorage"] as const) {
      try {
        window[storage].clear();
      } catch {
        // Storage can be blocked in embedded previews.
      }
    }
    // Fall back to expiring script-accessible app cookies when the header is ignored.
    for (const cookie of document.cookie.split(";")) {
      const name = cookie.slice(0, cookie.indexOf("=")).trim();
      if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
    }
  }
  const serverConfirmed =
    server?.application === "revoked" &&
    (server.auth === "revoked" || server.auth === "already_ended");
  return {
    browserSignedOut,
    message: !browserSignedOut
      ? "Sign-out could not be confirmed. Check your connection and try again."
      : !serverConfirmed
        ? "Signed out in this browser. Server session revocation could not be confirmed."
        : null,
  };
}
