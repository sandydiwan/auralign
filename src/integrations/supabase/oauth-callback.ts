import { supabase } from "./client";

export type OAuthOutcome =
  "success" | "cancelled" | "missing" | "failed" | "email_required" | "identity_conflict";

const failureMessages = {
  cancelled: "Sign-in wasn’t completed. Choose a provider to try again.",
  missing: "This sign-in couldn’t be completed. Choose a provider to start again.",
  failed: "This sign-in couldn’t be completed. Choose a provider to start again.",
  email_required:
    "Sign-in needs a verified email address. Check your provider’s email settings and grant email access, or choose another provider.",
  identity_conflict:
    "This sign-in method couldn’t be linked. Sign in using the method you used for your existing account.",
} satisfies Record<Exclude<OAuthOutcome, "success">, string>;

export function oauthFailureMessage(outcome: string | null) {
  if (!outcome || !Object.hasOwn(failureMessages, outcome)) return undefined;
  return failureMessages[outcome as keyof typeof failureMessages];
}

function classifyCallbackFailure(code: string | null, description?: string | null): OAuthOutcome {
  if (
    code === "provider_email_needs_verification" ||
    code === "email_not_confirmed" ||
    description === "Error getting user email from external provider"
  )
    return "email_required";
  if (
    code === "identity_already_exists" ||
    code === "email_exists" ||
    code === "email_conflict_identity_not_deletable"
  )
    return "identity_conflict";
  return "failed";
}

const callbackErrors = ["error", "error_code", "error_description"];
let pending: { path: string; result: Promise<OAuthOutcome> } | undefined;

export function finishOAuthCallback(legacy = false): Promise<OAuthOutcome> | undefined {
  const url = new URL(window.location.href);
  if (pending?.path === url.pathname) return pending.result;
  const fragment = new URLSearchParams(url.hash.slice(1));
  const failed = [url.searchParams, fragment].some((params) =>
    callbackErrors.some((key) => params.has(key)),
  );
  const code = url.searchParams.get("code");
  if (legacy && !failed && !url.searchParams.has("code")) return undefined;
  const flowId = url.searchParams.get("sb_flow_id");

  // Keep the code out of history immediately. Pass the flow ID explicitly
  // because Supabase can no longer recover it from the scrubbed URL.
  window.history.replaceState(window.history.state, "", url.pathname);
  if (failed) {
    const code = url.searchParams.get("error_code") ?? fragment.get("error_code");
    const description =
      url.searchParams.get("error_description") ?? fragment.get("error_description");
    const result = classifyCallbackFailure(code, description);
    const error = url.searchParams.get("error") ?? fragment.get("error");
    const cancelled =
      (code === null || code === "" || code === "access_denied") &&
      (error === "access_denied" || code === "access_denied");
    return Promise.resolve(result === "failed" && cancelled ? "cancelled" : result);
  }
  if (!code) return Promise.resolve("missing");

  const result = (async (): Promise<OAuthOutcome> => {
    try {
      const { data, error } = flowId
        ? await supabase.auth.exchangeCodeForSession(code, { flowId })
        : await supabase.auth.exchangeCodeForSession(code);
      if (error) return classifyCallbackFailure(error.code ?? null);
      return data.session ? "success" : "failed";
    } catch {
      return "failed";
    }
  })();
  const exchange = { path: url.pathname, result };
  pending = exchange;
  void result.then(() => {
    if (pending === exchange) pending = undefined;
  });
  return result;
}
