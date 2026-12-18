import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOutApplicationSession } from "@/auth.functions";
import { signOutCurrentBrowser } from "@/integrations/supabase/sign-out";

const mock = vi.hoisted(() => ({
  getRequest: vi.fn(),
  getCookie: vi.fn(),
  setCookie: vi.fn(),
  setResponseHeader: vi.fn(),
  rpc: vi.fn(),
  revokeAuth: vi.fn(),
  browserSignOut: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      handler: (handler: () => unknown) => handler,
    };
    return builder;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: mock.getRequest,
  getCookie: mock.getCookie,
  setCookie: mock.setCookie,
  setResponseHeader: mock.setResponseHeader,
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseIdentity: {} }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { admin: { signOut: mock.revokeAuth } } }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: mock.browserSignOut, getSession: mock.getSession } },
}));
vi.mock("@/server/phase2/database.server", () => ({ callPhase2Function: mock.rpc }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-only");
  mock.getRequest.mockReturnValue({
    headers: new Headers({ Authorization: "Bearer test-access-token" }),
  });
  mock.getCookie.mockReturnValue("test-app-cookie");
  mock.rpc.mockResolvedValue(true);
  mock.revokeAuth.mockResolvedValue({ error: null });
  mock.browserSignOut.mockResolvedValue({ error: null });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("local sign-out reporting", () => {
  it("reports both successful revocations, expires the cookie and keeps local scope", async () => {
    await expect(signOutApplicationSession()).resolves.toEqual({
      application: "revoked",
      auth: "revoked",
    });
    expect(mock.revokeAuth).toHaveBeenCalledExactlyOnceWith("test-access-token", "local");
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("revoke_application_session", {
      p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(mock.setCookie).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      "",
      expect.objectContaining({ httpOnly: true, maxAge: 0 }),
    );
    expect(mock.setResponseHeader).toHaveBeenCalledWith("Clear-Site-Data", '"cookies"');
  });

  it("does not claim revocation if the authenticated bearer and app cookie are missing", async () => {
    mock.getRequest.mockReturnValue({ headers: new Headers() });
    mock.getCookie.mockReturnValue(undefined);
    await expect(signOutApplicationSession()).resolves.toEqual({
      application: "missing_credentials",
      auth: "missing_credentials",
    });
    expect(mock.revokeAuth).not.toHaveBeenCalled();
    expect(mock.rpc).not.toHaveBeenCalled();
    expect(mock.setCookie).toHaveBeenCalledOnce();
    await expect(signOutCurrentBrowser()).resolves.toMatchObject({
      browserSignedOut: true,
      message: expect.stringContaining("revocation could not be confirmed"),
    });
  });

  it("reports a false application RPC result as no active match", async () => {
    mock.rpc.mockResolvedValue(false);
    await expect(signOutApplicationSession()).resolves.toEqual({
      application: "no_active_match",
      auth: "revoked",
    });
    expect(mock.setCookie).toHaveBeenCalledOnce();
  });

  it("reports actual failures and still expires the cookie", async () => {
    mock.rpc.mockRejectedValue(new Error("private RPC detail"));
    mock.revokeAuth.mockResolvedValue({ error: { status: 403, code: "bad_jwt" } });
    await expect(signOutApplicationSession()).resolves.toEqual({
      application: "failed",
      auth: "failed",
    });
    expect(mock.setCookie).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith("Auth session revocation failed", { status: 403 });
  });

  it("distinguishes an already-ended Auth session from a new revocation", async () => {
    mock.revokeAuth.mockResolvedValue({ error: { status: 403, code: "session_not_found" } });
    await expect(signOutApplicationSession()).resolves.toEqual({
      application: "revoked",
      auth: "already_ended",
    });
    await expect(signOutCurrentBrowser()).resolves.toEqual({
      browserSignedOut: true,
      message: null,
    });
  });

  it("accepts browser cleanup after a duplicate logout receives session_not_found", async () => {
    mock.browserSignOut.mockResolvedValue({ error: { status: 403, code: "session_not_found" } });
    mock.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(signOutCurrentBrowser()).resolves.toEqual({
      browserSignedOut: true,
      message: null,
    });
    expect(mock.browserSignOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("clears app cookies and both kinds of web storage after signing out", async () => {
    localStorage.setItem("saved-preference", "value");
    sessionStorage.setItem("pending-scan", "value");
    document.cookie = "sidebar_state=true; Path=/";
    expect(document.cookie).toContain("sidebar_state=true");

    await expect(signOutCurrentBrowser()).resolves.toMatchObject({ browserSignedOut: true });

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });
});
