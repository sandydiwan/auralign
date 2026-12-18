import { describe, expect, it, vi } from "vitest";
import { verifySupabaseIdentity } from "./identity.server";

const valid = {
  sub: "123e4567-e89b-42d3-a456-426614174000",
  session_id: "123e4567-e89b-42d3-b456-426614174001",
  exp: Math.floor(Date.now() / 1000) + 600,
  role: "authenticated",
};

function verifier(
  claims: Record<string, unknown> | null = valid,
  userId: string | null = valid.sub,
) {
  return {
    getClaims: vi.fn(
      async (): Promise<{ claims: Record<string, unknown> | null; error: unknown | null }> => ({
        claims,
        error: null,
      }),
    ),
    getUser: vi.fn(async (): Promise<{ userId: string | null; error: unknown | null }> => ({
      userId,
      error: null,
    })),
  };
}

describe("verified Supabase identity", () => {
  it("accepts only matching, unexpired verified user and session claims", async () => {
    await expect(verifySupabaseIdentity("a.b.c", verifier())).resolves.toEqual({
      userId: valid.sub,
      authSessionId: valid.session_id,
    });
  });

  it("takes the display name from the live Auth user record", async () => {
    const check = {
      ...verifier(),
      getUser: async () => ({
        userId: valid.sub,
        userMetadata: { full_name: "  Jamie   Tan ", name: "Alternate" },
        error: null,
      }),
    };
    await expect(verifySupabaseIdentity("a.b.c", check)).resolves.toMatchObject({
      displayName: "Jamie Tan",
    });
  });

  it.each([
    ["missing token", "", valid, valid.sub],
    ["expired claim", "a.b.c", { ...valid, exp: 1 }, valid.sub],
    ["mismatched Auth user", "a.b.c", valid, "123e4567-e89b-42d3-b456-426614174002"],
    ["missing session claim", "a.b.c", { ...valid, session_id: undefined }, valid.sub],
    ["untrusted role", "a.b.c", { ...valid, role: "service_role" }, valid.sub],
  ])("rejects %s", async (_name, token, claims, userId) => {
    await expect(
      verifySupabaseIdentity(
        token as string,
        verifier(claims as Record<string, unknown>, userId as string),
      ),
    ).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("rejects a refused live-user lookup", async () => {
    const check = verifier();
    check.getUser.mockResolvedValue({ userId: null, error: new Error("revoked") });
    await expect(verifySupabaseIdentity("a.b.c", check)).rejects.toMatchObject({
      code: "unauthorized",
    });
  });

  it("distinguishes an upstream outage from invalid credentials", async () => {
    const check = verifier();
    check.getUser.mockResolvedValue({ userId: null, error: { status: 503 } });
    await expect(verifySupabaseIdentity("a.b.c", check)).rejects.toMatchObject({
      code: "internal_error",
    });
    check.getUser.mockRejectedValue(new TypeError("fetch failed"));
    await expect(verifySupabaseIdentity("a.b.c", check)).rejects.toMatchObject({
      code: "internal_error",
    });
  });
});
