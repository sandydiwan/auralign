import { isOAuthProviderEnabled, supabase } from "../integrations/supabase/client";
import { finishOAuthCallback, oauthFailureMessage } from "../integrations/supabase/oauth-callback";

const PROVIDERS = [
  { id: "google", name: "Google", provider: "google" },
  { id: "outlook", name: "Microsoft", provider: "azure", scopes: "email" },
  // Supabase adds Facebook's email scope by default.
  { id: "facebook", name: "Facebook", provider: "facebook", scopes: "public_profile" },
] as const;

export function wireSignIn(
  root: HTMLElement,
  navigate: (path: string) => void = (path) => window.location.replace(path),
): () => void {
  const status = root.querySelector<HTMLElement>("[data-sign-in-status]");
  const controller = new AbortController();
  if (!status) return () => controller.abort();

  const buttons = root.querySelectorAll<HTMLButtonElement>(".social-btn");
  let busy = false;
  const setBusy = (value: boolean) => {
    busy = value;
    for (const button of buttons) {
      button.disabled = value;
    }
  };

  const message = oauthFailureMessage(new URLSearchParams(window.location.search).get("oauth"));
  if (message) {
    window.history.replaceState(window.history.state, "", "/sign-in");
    status.textContent = message;
  }
  const legacyCallback = finishOAuthCallback(true);
  if (legacyCallback) {
    setBusy(true);
    status.textContent = "Finishing sign-in…";
    void legacyCallback.then((result) => {
      if (controller.signal.aborted) return;
      if (result === "success") {
        navigate("/");
        return;
      }
      status.textContent = oauthFailureMessage(result) ?? "";
      setBusy(false);
    });
  }

  for (const option of PROVIDERS) {
    const button = root.querySelector<HTMLButtonElement>(`.social-${option.id}`);
    if (!button) continue;

    button.addEventListener(
      "click",
      async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        status.textContent = `Connecting to ${option.name}…`;

        try {
          if (!(await isOAuthProviderEnabled(option.provider, controller.signal))) {
            status.textContent = `${option.name} sign-in isn’t enabled for this environment yet.`;
            setBusy(false);
            return;
          }
          if (controller.signal.aborted) return;
          const { error } = await supabase.auth.signInWithOAuth({
            provider: option.provider,
            options: {
              redirectTo: new URL(
                option.provider === "azure" ? "/sign-in" : "/auth/callback",
                window.location.origin,
              ).href,
              ...("scopes" in option ? { scopes: option.scopes } : {}),
            },
          });
          if (error) throw error;
        } catch {
          if (controller.signal.aborted) return;
          status.textContent = `${option.name} sign-in is unavailable. Check that this provider is enabled in Supabase Auth and that this URL is allowed.`;
          setBusy(false);
        }
      },
      { signal: controller.signal },
    );
  }

  return () => controller.abort();
}
