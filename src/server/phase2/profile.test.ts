import { describe, expect, it, vi } from "vitest";
import { ensureProfile, schedulePackageCancellation } from "./profile.server";

const mock = vi.hoisted(() => ({
  from: vi.fn(),
  upsert: vi.fn(),
  abortSignal: vi.fn(),
  guard: vi.fn(),
  checkEntitlement: vi.fn(),
}));
vi.mock("../../integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mock.from },
}));
vi.mock("./database.server", () => ({ phase2DatabaseConfig: mock.guard }));
vi.mock("./operations.server", () => ({ phase2: { checkEntitlement: mock.checkEntitlement } }));

it("only schedules cancellation for the verified user's current subscription", async () => {
  mock.checkEntitlement.mockResolvedValue([
    { eligible: true, subscription_id: "subscription", period_end: "2026-12-10T12:00:00Z" },
  ]);
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi
      .fn()
      .mockResolvedValueOnce({
        data: { cancel_at_period_end: false, plan_prices: { plans: { name: "Aura Pro" } } },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { cancel_at_period_end: false, plan_prices: { plans: { name: "Aura Pro" } } },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "subscription" }, error: null }),
  };
  mock.from.mockReturnValue(query);
  const details = { reason: "Too expensive", feedback: "The price changed." };
  await expect(schedulePackageCancellation("verified-user", "other", details)).resolves.toBeNull();
  expect(query.update).not.toHaveBeenCalled();
  query.eq.mockClear();
  await expect(
    schedulePackageCancellation("verified-user", "subscription", details),
  ).resolves.toMatchObject({
    id: "subscription",
    renews: false,
  });
  expect(query.update).toHaveBeenCalledExactlyOnceWith({
    cancel_at_period_end: true,
    cancellation_reason: details.reason,
    cancellation_feedback: details.feedback,
  });
  expect(query.eq.mock.calls.slice(-3)).toEqual([
    ["user_id", "verified-user"],
    ["id", "subscription"],
    ["cancel_at_period_end", false],
  ]);
  expect(query.in).toHaveBeenCalledWith("status", ["active", "trialing"]);
});

describe("authenticated profile bootstrap", () => {
  it("stores the sign-in name on creation and only backfills null display names", async () => {
    const update = vi.fn();
    const eq = vi.fn();
    const is = vi.fn();
    mock.from.mockReturnValue({ upsert: mock.upsert, update });
    mock.upsert.mockReturnValue({ abortSignal: mock.abortSignal });
    update.mockReturnValue({ eq });
    eq.mockReturnValue({ is });
    is.mockReturnValue({ abortSignal: mock.abortSignal });
    mock.abortSignal.mockResolvedValue({ error: null });
    await ensureProfile("verified-user", "Jamie Tan");
    expect(mock.upsert).toHaveBeenCalledWith(
      { id: "verified-user", display_name: "Jamie Tan" },
      expect.objectContaining({ onConflict: "id", ignoreDuplicates: true }),
    );
    expect(update).toHaveBeenCalledWith({ display_name: "Jamie Tan" });
    expect(eq).toHaveBeenCalledWith("id", "verified-user");
    expect(is).toHaveBeenCalledWith("display_name", null);
    mock.guard.mockClear();
  });

  it("uses the verified identity as the only value and ignores existing profile rows", async () => {
    mock.from.mockReturnValue({ upsert: mock.upsert });
    mock.upsert.mockReturnValue({ abortSignal: mock.abortSignal });
    mock.abortSignal.mockResolvedValue({ error: null });
    await Promise.all([ensureProfile("verified-user"), ensureProfile("verified-user")]);
    expect(mock.guard).toHaveBeenCalledTimes(2);
    expect(mock.from).toHaveBeenCalledWith("profiles");
    expect(mock.upsert).toHaveBeenCalledWith(
      { id: "verified-user" },
      { onConflict: "id", ignoreDuplicates: true, defaultToNull: false },
    );
    mock.abortSignal.mockResolvedValueOnce({ error: { message: "private database error" } });
    await expect(ensureProfile("verified-user")).rejects.toThrow("Could not prepare your profile.");
  });
});
