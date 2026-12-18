import { beforeEach, describe, expect, it, vi } from "vitest";
import { getEntryDestination } from "./entry.functions";

const mock = vi.hoisted(() => ({
  verify: vi.fn(),
  establish: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({ handler: (handler: unknown) => handler }),
    validator: () => ({
      handler:
        (handler: (input: { data?: "today" }) => unknown) =>
        (input = {}) =>
          handler(input),
    }),
  }),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({
  getVerifiedIdentity: mock.verify,
  optionalSupabaseIdentity: {},
}));
vi.mock("@/server/phase2/session.server", () => ({
  ensureAuthenticatedApplicationSession: mock.establish,
}));
vi.mock("./state.server", () => ({ resolveAccountEntry: mock.resolve }));

beforeEach(() => vi.resetAllMocks());

describe("provider-neutral entry", () => {
  it("establishes a verified account session before routing a new user to Welcome", async () => {
    mock.verify.mockResolvedValue({
      userId: "new-auth-id",
      authSessionId: "new-session",
      email: "new@example.com",
      displayName: "New User",
    });
    mock.resolve.mockResolvedValue("/");
    await expect(getEntryDestination()).resolves.toEqual({
      destination: "/",
      account: { email: "new@example.com" },
    });
    expect(mock.establish).toHaveBeenCalledExactlyOnceWith(
      "new-auth-id",
      "new-session",
      "New User",
    );
    expect(mock.resolve).toHaveBeenCalledExactlyOnceWith("new-auth-id");
    expect(mock.establish.mock.invocationCallOrder[0]).toBeLessThan(
      mock.resolve.mock.invocationCallOrder[0]!,
    );
  });

  it("resolves the original account on returning sessions even if provider email changes", async () => {
    // Supabase, not the app, decides whether an OAuth identity belongs to this Auth user.
    mock.verify
      .mockResolvedValueOnce({
        userId: "existing-auth-id",
        authSessionId: "previous-session",
        email: "first@example.com",
      })
      .mockResolvedValueOnce({
        userId: "existing-auth-id",
        authSessionId: "next-session",
        email: "second@example.com",
      });
    mock.resolve.mockResolvedValue("/today");
    await expect(getEntryDestination()).resolves.toEqual({ destination: "/today", account: null });
    await expect(getEntryDestination()).resolves.toEqual({ destination: "/today", account: null });
    expect(mock.resolve.mock.calls).toEqual([["existing-auth-id"], ["existing-auth-id"]]);
    expect(mock.establish.mock.calls).toEqual([
      ["existing-auth-id", "previous-session", undefined],
      ["existing-auth-id", "next-session", undefined],
    ]);
  });
});
