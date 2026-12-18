import { afterEach, describe, expect, it, vi } from "vitest";
import screenHtml from "@/screens/sign-in.html?raw";

const auth = vi.hoisted(() => ({
  signInWithOAuth: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  isOAuthProviderEnabled: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth },
  isOAuthProviderEnabled: auth.isOAuthProviderEnabled,
}));

import { wireSignIn } from "@/screens/sign-in";
import { finishOAuthCallback } from "@/integrations/supabase/oauth-callback";

describe("Supabase social sign-in", () => {
  afterEach(() => {
    vi.resetAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["google", "google", "/auth/callback", undefined],
    ["outlook", "azure", "/sign-in", "email"],
    ["facebook", "facebook", "/auth/callback", "public_profile"],
  ])("starts %s sign-in using PKCE", async (button, provider, callback, scopes) => {
    auth.isOAuthProviderEnabled.mockResolvedValue(true);
    auth.signInWithOAuth.mockResolvedValue({ data: {}, error: null });
    const root = document.createElement("div");
    root.innerHTML = screenHtml;
    const cleanup = wireSignIn(root);

    root.querySelector<HTMLButtonElement>(`.social-${button}`)!.click();

    await vi.waitFor(() =>
      expect(auth.signInWithOAuth).toHaveBeenCalledWith({
        provider,
        options: {
          redirectTo: `${window.location.origin}${callback}`,
          ...(scopes ? { scopes } : {}),
        },
      }),
    );
    cleanup();
  });

  it("exchanges a callback code once and resumes the app entry", async () => {
    window.history.replaceState(null, "", "/sign-in?code=test-code");
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: {} }, error: null });
    const root = document.createElement("div");
    root.innerHTML = screenHtml;
    const navigate = vi.fn();
    const firstMount = wireSignIn(root, navigate);
    firstMount();
    const cleanup = wireSignIn(root, navigate);
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith("/"));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("test-code");
    expect(window.location.search).toBe("");
    cleanup();
  });

  it("scrubs a dedicated callback before exchange and preserves its PKCE flow ID", async () => {
    window.history.replaceState(null, "", "/auth/callback?code=test&sb_flow_id=flow#token");
    auth.exchangeCodeForSession.mockImplementation(async () => {
      expect(window.location.search).toBe("");
      expect(window.location.hash).toBe("");
      return { data: { session: {} }, error: null };
    });
    const exchange = finishOAuthCallback();
    expect(finishOAuthCallback()).toBe(exchange);
    await expect(exchange).resolves.toBe("success");
    await expect(finishOAuthCallback()).resolves.toBe("missing");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("test", { flowId: "flow" });
  });

  it("treats an expired or invalid code as a failed callback", async () => {
    window.history.replaceState(null, "", "/auth/callback?code=expired");
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: new Error() });
    await expect(finishOAuthCallback()).resolves.toBe("failed");
    expect(window.location.search).toBe("");
  });

  it("blocks duplicate Facebook sign-in submissions while the request is pending", async () => {
    auth.isOAuthProviderEnabled.mockResolvedValue(true);
    auth.signInWithOAuth.mockReturnValue(new Promise(() => {}));
    const root = document.createElement("div");
    root.innerHTML = screenHtml;
    const cleanup = wireSignIn(root);
    const facebook = root.querySelector<HTMLButtonElement>(".social-facebook")!;
    facebook.click();
    facebook.click();
    await vi.waitFor(() => expect(auth.signInWithOAuth).toHaveBeenCalledOnce());
    expect(facebook.disabled).toBe(true);
    cleanup();
  });

  it.each([
    [
      "error=server_error&error_description=Error+getting+user+email+from+external+provider",
      "email_required",
    ],
    ["error=access_denied&error_code=provider_email_needs_verification", "email_required"],
    ["error=server_error&error_code=identity_already_exists", "identity_conflict"],
    ["error=access_denied", "cancelled"],
  ])("safely handles the provider callback %s", async (query, outcome) => {
    window.history.replaceState(null, "", `/auth/callback?${query}`);
    await expect(finishOAuthCallback()).resolves.toBe(outcome);
    expect(window.location.search).toBe("");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it.each([
    ["email_required", "needs a verified email address"],
    ["identity_conflict", "Sign in using the method you used for your existing account"],
  ])("shows the safe %s recovery message", (outcome, message) => {
    window.history.replaceState(null, "", `/sign-in?oauth=${outcome}`);
    const root = document.createElement("div");
    root.innerHTML = screenHtml;
    const cleanup = wireSignIn(root);
    expect(root.querySelector("[data-sign-in-status]")?.textContent).toContain(message);
    expect(window.location.search).toBe("");
    cleanup();
  });

  it("keeps the page usable when the OAuth provider is disabled", async () => {
    auth.isOAuthProviderEnabled.mockResolvedValue(false);
    const root = document.createElement("div");
    root.innerHTML = screenHtml;
    const cleanup = wireSignIn(root);

    root.querySelector<HTMLButtonElement>(".social-google")!.click();

    await vi.waitFor(() =>
      expect(root.querySelector("[data-sign-in-status]")?.textContent).toContain(
        "isn’t enabled for this environment",
      ),
    );
    expect(auth.signInWithOAuth).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLButtonElement>(".social-google")?.disabled).toBe(false);
    cleanup();
  });

  it("handles a cancelled provider callback without exposing provider details", async () => {
    window.history.replaceState(null, "", "/sign-in?error=access_denied&error_description=private");
    const root = document.createElement("div");
    root.innerHTML = screenHtml;
    const cleanup = wireSignIn(root);
    await vi.waitFor(() => expect(root.textContent).toContain("Choose a provider to try again"));
    expect(root.textContent).not.toContain("private");
    expect(window.location.search).toBe("");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    cleanup();
  });
});
