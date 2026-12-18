import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  cancelAirwallexAtPeriodEnd,
  confirmAirwallexCheckout,
  startAirwallexCheckout,
} from "./airwallex.server";
import { handleAirwallexWebhook } from "./airwallex-webhook.server";

const mock = vi.hoisted(() => ({ rpc: vi.fn(), entitlement: vi.fn() }));
vi.mock("./database.server", () => ({
  callPhase2Function: mock.rpc,
  phase2DatabaseConfig: vi.fn(),
}));
vi.mock("./operations.server", () => ({ phase2: { checkEntitlement: mock.entitlement } }));
vi.mock("../../integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

const attemptId = "4c06f531-10b7-411b-982d-c9d9ca954000";
const attempt = {
  id: attemptId,
  price_id: "pri_monthly",
  checkout_id: null,
  trial_end: "2026-12-31T00:00:00Z",
};
const metadata = { auralign_attempt_id: attemptId };
const checkout = {
  id: "bco_test",
  metadata,
  url: "https://checkout.airwallex.com/pay",
  status: "ACTIVE",
};
const subscription = {
  id: "sub_test",
  metadata,
  billing_customer_id: "bcus_test",
  legal_entity_id: "le_test",
  linked_payment_account_id: "acct_test",
  currency: "USD",
  status: "IN_TRIAL",
  trial_starts_at: "2026-12-01T00:00:00Z",
  trial_ends_at: attempt.trial_end,
  cancel_at_period_end: false,
  updated_at: "2026-12-01T00:00:01Z",
};
const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  for (const [name, value] of Object.entries({
    API_BASE_URL: "https://api.sandbox.airwallex.com",
    APP_BASE_URL: "http://localhost:3000",
    CLIENT_ID: "fixture-client",
    API_KEY: "fixture-key",
    LEGAL_ENTITY_ID: "le_test",
    LINKED_PAYMENT_ACCOUNT_ID: "acct_test",
    PRICE_MONTHLY: "pri_monthly",
    WEBHOOK_SECRET: "fixture-secret",
  }))
    vi.stubEnv("AIRWALLEX_" + name, value);

  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith("/login"))
      return Response.json({ token: "fixture-token", expires_at: "2099-01-01T00:00:00Z" });
    if (url.endsWith("/prices/pri_monthly"))
      return Response.json({
        id: "pri_monthly",
        active: true,
        currency: "USD",
        flat_amount: 19.99,
        pricing_model: "FLAT",
        type: "RECURRING",
        recurring: { period: 1, period_unit: "MONTH" },
      });
    if (url.endsWith("/billing_checkouts/create")) return Response.json(checkout);
    if (url.endsWith("/billing_checkouts/bco_test"))
      return Response.json({ ...checkout, status: "COMPLETED", subscription_id: "sub_test" });
    if (url.endsWith("/subscriptions/sub_test")) return Response.json(subscription);
    if (url.endsWith("/subscriptions/sub_test/update"))
      return Response.json({ ...subscription, cancel_at_period_end: true });
    throw new Error("Unexpected Airwallex request");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("creates a hosted trial checkout with the reserved request ID and the allowed payment methods", async () => {
  mock.rpc.mockResolvedValueOnce(attempt);
  await expect(
    startAirwallexCheckout("user", true, "http://127.0.0.1:3000/_serverFn"),
  ).resolves.toEqual({
    status: "redirect",
    url: checkout.url,
  });
  const create = fetchMock.mock.calls.find(([url]) => url.endsWith("/billing_checkouts/create"));
  expect(JSON.parse(create?.[1].body)).toMatchObject({
    request_id: attemptId,
    success_url: "http://127.0.0.1:3000/pay?checkout=" + attemptId,
    line_items: [{ price_id: "pri_monthly", quantity: 1 }],
    payment_options: { payment_method_types: ["card", "applepay", "googlepay"] },
    subscription_data: { trial_ends_at: attempt.trial_end },
  });
  expect(mock.rpc).toHaveBeenLastCalledWith("save_airwallex_checkout", {
    p_attempt_id: attemptId,
    p_checkout_id: checkout.id,
    p_closed: false,
  });
});

it("does not create a paid checkout when the user reviewed trial terms", async () => {
  mock.rpc.mockResolvedValueOnce({ ...attempt, trial_end: null });
  await expect(startAirwallexCheckout("user", true)).resolves.toEqual({ status: "terms_changed" });
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/create"))).toBe(false);
});

it("checks ownership before retrieving a returned checkout", async () => {
  mock.rpc.mockResolvedValueOnce(null);
  await expect(confirmAirwallexCheckout("user", attemptId)).resolves.toBe("unavailable");
  expect(mock.rpc).toHaveBeenCalledWith("get_airwallex_checkout", {
    p_attempt_id: attemptId,
    p_user_id: "user",
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("schedules cancellation with Airwallex and keeps the existing trial entitlement dates", async () => {
  mock.rpc.mockResolvedValueOnce({ ...attempt, checkout_id: checkout.id });
  await cancelAirwallexAtPeriodEnd("user", subscription.id);
  expect(mock.rpc).toHaveBeenNthCalledWith(1, "get_airwallex_checkout", {
    p_attempt_id: attemptId,
    p_user_id: "user",
  });
  const update = fetchMock.mock.calls.find(([url]) =>
    url.endsWith("/subscriptions/sub_test/update"),
  );
  expect(update?.[1].method).toBe("POST");
  expect(JSON.parse(update?.[1].body)).toEqual({
    request_id: expect.stringMatching(/^[\da-f-]{36}$/),
    cancel_at_period_end: true,
  });
  expect(mock.rpc).toHaveBeenLastCalledWith("sync_airwallex_subscription", {
    p_attempt_id: attemptId,
    p_state: expect.objectContaining({
      status: "trialing",
      trial_end: attempt.trial_end,
      period_end: attempt.trial_end,
      cancel_at_period_end: true,
      cancelled_at: null,
    }),
  });
});

it("leaves provider billing unchanged when the checkout belongs to another user", async () => {
  mock.rpc.mockResolvedValueOnce(null);
  await expect(cancelAirwallexAtPeriodEnd("other-user", subscription.id)).rejects.toThrow(
    "Airwallex checkout is unavailable.",
  );
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/update"))).toBe(false);
  expect(mock.rpc).toHaveBeenCalledTimes(1);
});

it("rejects tampered webhook bodies and reconciles signed checkout completion", async () => {
  mock.rpc.mockResolvedValueOnce({ ...attempt, checkout_id: checkout.id });
  const body = JSON.stringify({ name: "billing_checkout.completed", data: { id: checkout.id } });
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", "fixture-secret")
    .update(timestamp + body)
    .digest("hex");
  const event = (payload: string) =>
    new Request("https://auralign.test/api/webhooks/airwallex", {
      method: "POST",
      body: payload,
      headers: { "x-timestamp": timestamp, "x-signature": signature },
    });
  expect((await handleAirwallexWebhook(event(body + " "))).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
  expect((await handleAirwallexWebhook(event(body))).status).toBe(204);
  expect(mock.rpc).toHaveBeenLastCalledWith("sync_airwallex_subscription", {
    p_attempt_id: attemptId,
    p_state: expect.objectContaining({
      id: subscription.id,
      status: "trialing",
      trial_end: attempt.trial_end,
    }),
  });
});
