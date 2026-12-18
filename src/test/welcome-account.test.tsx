import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import welcomeHtml from "@/screens/welcome.html?raw";

const mock = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  getEntry: vi.fn(),
  serverSignOut: vi.fn(),
  browserSignOut: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mock.navigate,
  useLocation: () => undefined,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: mock.getSession,
      onAuthStateChange: mock.onAuthStateChange,
      signOut: mock.browserSignOut,
    },
  },
}));
vi.mock("@/entry/entry.functions", () => ({ getEntryDestination: mock.getEntry }));
vi.mock("@/auth.functions", () => ({ signOutApplicationSession: mock.serverSignOut }));
vi.mock("@/screens/palm-scan", () => ({ attachPendingPalm: vi.fn(), wirePalmScan: vi.fn() }));

import { WelcomeEntry } from "@/screens/WelcomeEntry";

const welcome = { id: "welcome", title: "Welcome", description: "", html: welcomeHtml };
const browserSession = { user: { id: "test-user" }, access_token: "test-token" };
const verifiedAccount = { destination: "/", account: { email: "member@example.com" } };
const scanLink = () => screen.getByRole("link", { name: "Scan My Palm" });
const signInLink = () => screen.getByRole("link", { name: /Already have an account/ });
const accountButton = () => screen.getByRole("button", { name: "My Account" });

beforeEach(() => {
  vi.resetAllMocks();
  mock.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

describe("Welcome account access", () => {
  it("preserves the guest links and shows no account button", async () => {
    mock.getSession.mockResolvedValue({ data: { session: null } });
    render(<WelcomeEntry screen={welcome} />);
    await screen.findByRole("link", { name: "Scan My Palm" });
    expect(scanLink()).toHaveAttribute("href", "/palm-scan");
    expect(signInLink()).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByRole("button", { name: "My Account" })).not.toBeInTheDocument();
    expect(mock.getEntry).not.toHaveBeenCalled();
  });

  it("waits for server verification and handles verification errors without a guest flash", async () => {
    mock.getSession.mockResolvedValue({ data: { session: browserSession } });
    let fail!: (error: Error) => void;
    mock.getEntry.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    render(<WelcomeEntry screen={welcome} />);
    expect(screen.getByRole("status")).toHaveTextContent("Getting your account ready");
    expect(screen.queryByRole("link", { name: /Already have an account/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "My Account" })).not.toBeInTheDocument();
    await waitFor(() => expect(mock.getEntry).toHaveBeenCalledOnce());
    await act(async () => fail(new Error("Service unavailable")));
    expect(screen.getByRole("alert")).toHaveTextContent("couldn’t load your account");
    expect(screen.queryByRole("link", { name: /Already have an account/ })).not.toBeInTheDocument();
  });

  it("shows the verified email and closes with Escape or an outside tap", async () => {
    mock.getSession.mockResolvedValue({ data: { session: browserSession } });
    mock.getEntry.mockResolvedValue(verifiedAccount);
    render(<WelcomeEntry screen={welcome} />);
    await screen.findByRole("button", { name: "My Account" });
    expect(scanLink()).toHaveAttribute("href", "/palm-scan");
    expect(screen.queryByRole("link", { name: /Already have an account/ })).not.toBeInTheDocument();
    fireEvent.keyDown(accountButton(), { key: "ArrowDown" });
    expect(screen.getByText("member@example.com")).toBeVisible();
    const signOut = screen.getByRole("button", { name: "Sign Out" });
    expect(signOut).toHaveFocus();
    fireEvent.keyDown(signOut, { key: "Escape" });
    expect(accountButton()).toHaveFocus();
    expect(accountButton()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(accountButton());
    fireEvent.pointerDown(scanLink());
    expect(accountButton()).toHaveAttribute("aria-expanded", "false");
  });

  it.each([true, false])(
    "restores guest Welcome and reports revocation status (confirmed=%s)",
    async (confirmed) => {
      mock.getSession.mockResolvedValue({ data: { session: browserSession } });
      mock.getEntry.mockResolvedValue(verifiedAccount);
      let finish!: (result: {
        application: "revoked" | "failed";
        auth: "revoked" | "failed";
      }) => void;
      mock.serverSignOut.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      mock.browserSignOut.mockImplementation(async () => {
        mock.getSession.mockResolvedValue({ data: { session: null } });
        return { error: null };
      });
      render(<WelcomeEntry screen={welcome} />);
      fireEvent.click(await screen.findByRole("button", { name: "My Account" }));
      const signOut = screen.getByRole("button", { name: "Sign Out" });
      fireEvent.click(signOut);
      fireEvent.click(signOut);
      expect(mock.serverSignOut).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: /Signing out/ })).toBeDisabled();
      await act(async () =>
        finish({
          application: confirmed ? "revoked" : "failed",
          auth: confirmed ? "revoked" : "failed",
        }),
      );
      await screen.findByRole("link", { name: /Already have an account/ });
      expect(mock.browserSignOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
      expect(screen.queryByRole("button", { name: "My Account" })).not.toBeInTheDocument();
      if (confirmed) expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      else expect(screen.getByRole("alert")).toHaveTextContent("revocation could not be confirmed");
    },
  );

  it("keeps the account menu available for retry when browser sign-out fails", async () => {
    mock.getSession.mockResolvedValue({ data: { session: browserSession } });
    mock.getEntry.mockResolvedValue({ destination: "/", account: { email: null } });
    mock.serverSignOut.mockRejectedValue(new Error("server unavailable"));
    mock.browserSignOut.mockResolvedValue({ error: new Error("network failure") });
    render(<WelcomeEntry screen={welcome} />);
    fireEvent.click(await screen.findByRole("button", { name: "My Account" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-out could not be confirmed");
    expect(screen.getByRole("button", { name: "Sign Out" })).toBeEnabled();
  });
});
