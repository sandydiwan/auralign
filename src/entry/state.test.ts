import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAccountEntry } from "./state.server";

const { from, checkEntitlement } = vi.hoisted(() => ({
  from: vi.fn(),
  checkEntitlement: vi.fn(),
}));
vi.mock("../integrations/supabase/client.server", () => ({ supabaseAdmin: { from } }));
vi.mock("../server/phase2/operations.server", () => ({ phase2: { checkEntitlement } }));

function query(data: unknown, error: unknown = null) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data, error }),
    maybeSingle: vi.fn().mockResolvedValue({ data, error }),
  };
}

describe("trusted account entry state", () => {
  const validBirth = { birth_date: "1990-01-02", birth_timezone: "Asia/Singapore" };
  let birth: ReturnType<typeof query>;
  let subscription: ReturnType<typeof query>;

  beforeEach(() => {
    vi.resetAllMocks();
    birth = query(null);
    subscription = query({ plan_prices: { plans: { features: { daily_predictions: true } } } });
    from.mockImplementation(
      (table: string) =>
        ({
          birth_details: birth,
          subscriptions: subscription,
        })[table],
    );
    checkEntitlement.mockResolvedValue([{ eligible: false }]);
  });

  it("lands on Birth Details until current birth details are saved, regardless of package", async () => {
    await expect(resolveAccountEntry("verified-user")).resolves.toBe("/birth-details");
    checkEntitlement.mockResolvedValue([{ eligible: true, subscription_id: "sub" }]);
    await expect(resolveAccountEntry("verified-user")).resolves.toBe("/birth-details");
    birth = query(validBirth);
    await expect(resolveAccountEntry("verified-user")).resolves.toBe("/cosmic");
    expect(checkEntitlement).not.toHaveBeenCalled();
  });

  it("uses only owned current birth records and skips the palm lookup when birth exists", async () => {
    birth = query(validBirth);
    await expect(resolveAccountEntry("verified-user", "today")).resolves.toBe("/cosmic");
    expect(birth.eq.mock.calls).toEqual([
      ["user_id", "verified-user"],
      ["is_current", true],
    ]);
    expect(from).not.toHaveBeenCalledWith("palm_readings");
  });

  it("opens Birth Details when no current birth record exists", async () => {
    await expect(resolveAccountEntry("verified-user", "today")).resolves.toBe("/birth-details");
    expect(from).not.toHaveBeenCalledWith("palm_readings");
  });

  it("requires the eligible subscription's plan feature and scopes the subscription read", async () => {
    birth = query(validBirth);
    checkEntitlement.mockResolvedValue([{ eligible: true, subscription_id: "sub" }]);
    await expect(resolveAccountEntry("verified-user", "today")).resolves.toBe("/today");
    expect(subscription.eq.mock.calls).toEqual([
      ["user_id", "verified-user"],
      ["id", "sub"],
    ]);
    subscription = query({ plan_prices: { plans: { features: {} } } });
    await expect(resolveAccountEntry("verified-user", "today")).resolves.toBe("/cosmic");
  });

  it("routes legacy birth records with invalid timezones to birth details when entitled", async () => {
    birth = query({ ...validBirth, birth_timezone: "Invalid/Zone" });
    checkEntitlement.mockResolvedValue([{ eligible: true, subscription_id: "sub" }]);
    await expect(resolveAccountEntry("verified-user", "today")).resolves.toBe("/birth-details");
  });

  it("fails closed on birth, entitlement, subscription, and subscription lookup errors", async () => {
    birth = query(null, new Error());
    await expect(resolveAccountEntry("verified-user", "today")).rejects.toMatchObject({
      code: "internal_error",
    });
    birth = query(null);
    checkEntitlement.mockRejectedValueOnce(new Error("Entitlement unavailable"));
    await expect(resolveAccountEntry("verified-user", "today")).rejects.toThrow(
      "Entitlement unavailable",
    );
    checkEntitlement.mockResolvedValue([{ eligible: true, subscription_id: "sub" }]);
    subscription = query(null, new Error());
    await expect(resolveAccountEntry("verified-user", "today")).rejects.toMatchObject({
      code: "internal_error",
    });
  });
});
