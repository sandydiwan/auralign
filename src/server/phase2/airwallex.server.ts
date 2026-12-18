import { z } from "zod";
import { AppError } from "../phase2/errors";
import { supabaseAdmin } from "../../integrations/supabase/client.server";
import { callPhase2Function, phase2DatabaseConfig } from "../phase2/database.server";
import { phase2 } from "../phase2/operations.server";

const checkoutPath = "/billing/billing_checkouts";
const subscriptionPath = "/billing/subscriptions";
const providerId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const date = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const optionalDate = z.preprocess(
  (value) => (value === "null" || value === "" ? null : value),
  date.nullish(),
);
const attemptSchema = z.object({
  id: z.string().uuid(),
  price_id: providerId,
  checkout_id: providerId.nullable(),
  trial_end: date.nullable(),
});
type Attempt = z.infer<typeof attemptSchema>;

const checkoutSchema = z.object({
  id: providerId,
  status: z.enum(["ACTIVE", "COMPLETED", "EXPIRED", "CANCELLED"]),
  metadata: z.object({ auralign_attempt_id: z.string().uuid().optional() }).nullish(),
  subscription_id: providerId.nullish(),
  url: z.string().url().nullish(),
});
type Checkout = z.infer<typeof checkoutSchema>;

const subscriptionSchema = z.object({
  id: providerId,
  billing_customer_id: providerId,
  legal_entity_id: providerId,
  linked_payment_account_id: providerId,
  currency: z.literal("USD"),
  metadata: z.object({ auralign_attempt_id: z.string().uuid() }),
  status: z.enum(["PENDING", "IN_TRIAL", "ACTIVE", "UNPAID", "CANCELLED"]),
  trial_starts_at: optionalDate,
  trial_ends_at: optionalDate,
  current_period_starts_at: optionalDate,
  current_period_ends_at: optionalDate,
  ends_at: optionalDate,
  cancel_at_period_end: z.boolean(),
  updated_at: date,
});
type Subscription = z.infer<typeof subscriptionSchema>;

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new AppError("internal_error", "Airwallex billing is not configured.");
  return value;
}

function airwallexOrigin() {
  const origin = required("AIRWALLEX_API_BASE_URL").replace(/\/api\/v1\/?$|\/$/g, "");
  if (origin !== "https://api.sandbox.airwallex.com" && origin !== "https://api.airwallex.com")
    throw new AppError("internal_error", "Airwallex API environment is invalid.");
  if (origin === "https://api.airwallex.com" && process.env["NODE_ENV"] !== "production")
    throw new AppError("internal_error", "Local billing requires the Airwallex sandbox.");
  return origin;
}

let tokenCache: { scope: string; token: string; expires: number } | undefined;

async function accessToken(origin: string) {
  const clientId = required("AIRWALLEX_CLIENT_ID");
  const apiKey = required("AIRWALLEX_API_KEY");
  const scope = JSON.stringify([origin, clientId, apiKey]);
  if (tokenCache?.scope === scope && tokenCache.expires > Date.now() + 60_000)
    return tokenCache.token;

  const response = await fetch(origin + "/api/v1/authentication/login", {
    method: "POST",
    headers: { "x-client-id": clientId, "x-api-key": apiKey },
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    console.error("Airwallex authentication failed", { status: response.status });
    throw new AppError("internal_error", "Airwallex could not authorize the billing request.");
  }
  const { token, expires_at } = z
    .object({
      token: z.string().min(1),
      expires_at: date,
    })
    .parse(await response.json());
  tokenCache = { scope, token, expires: Date.parse(expires_at) };
  return token;
}

async function billingRequest(path: string, body?: object): Promise<unknown> {
  const origin = airwallexOrigin();
  const token = await accessToken(origin);
  const response = await fetch(origin + "/api/v1" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "x-api-version": "2025-06-16",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    if (response.status === 401) tokenCache = undefined;
    console.error("Airwallex billing request failed", {
      resource: path.split("/")[2],
      status: response.status,
    });
    throw new AppError("internal_error", "Airwallex billing is temporarily unavailable.");
  }
  return response.json();
}

async function verifyMonthlyPrice(id: string) {
  const price = z
    .object({
      id: providerId,
      active: z.literal(true),
      currency: z.literal("USD"),
      flat_amount: z.number().nullish(),
      unit_amount: z.number().nullish(),
      pricing_model: z.enum(["FLAT", "PER_UNIT"]),
      metered: z.boolean().optional(),
      lot: z.unknown().optional(),
      type: z.literal("RECURRING"),
      recurring: z.object({ period: z.literal(1), period_unit: z.literal("MONTH") }),
    })
    .safeParse(await billingRequest("/billing/prices/" + id));
  if (!price.success || price.data.id !== id)
    throw new AppError("internal_error", "The Airwallex price does not match Aura Pro.");
  const item = price.data;
  const amount =
    item.pricing_model === "FLAT"
      ? item.flat_amount
      : item.metered === false && !item.lot
        ? item.unit_amount
        : null;
  if (amount !== 19.99)
    throw new AppError("internal_error", "The Airwallex price does not match Aura Pro.");
}

function appOrigin(requestUrl?: string) {
  const url = new URL(required("AIRWALLEX_APP_BASE_URL"));
  const loopbackHosts = ["localhost", "127.0.0.1"];
  const sandboxLoopback =
    airwallexOrigin() === "https://api.sandbox.airwallex.com" &&
    loopbackHosts.includes(url.hostname);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" && !(sandboxLoopback && url.protocol === "http:"))
  )
    throw new AppError("internal_error", "The billing return URL is invalid.");
  if (sandboxLoopback && requestUrl) {
    const request = new URL(requestUrl);
    // OAuth and the local launcher can use different loopback hostnames.
    // Return to the origin where the user's Supabase session is available.
    if (
      loopbackHosts.includes(request.hostname) &&
      request.protocol === url.protocol &&
      request.port === url.port &&
      !request.username &&
      !request.password
    )
      return request.origin;
  }
  return url.origin;
}

async function retrieveCheckout(id: string) {
  return checkoutSchema.parse(await billingRequest(checkoutPath + "/" + providerId.parse(id)));
}

async function retrieveSubscription(id: string) {
  return subscriptionSchema.parse(
    await billingRequest(subscriptionPath + "/" + providerId.parse(id)),
  );
}

async function getAttempt(id: string, userId?: string) {
  return attemptSchema.nullable().parse(
    await callPhase2Function("get_airwallex_checkout", {
      p_attempt_id: id,
      p_user_id: userId ?? null,
    }),
  );
}

async function saveCheckout(attempt: Attempt, checkout: Checkout) {
  if (
    checkout.metadata?.auralign_attempt_id !== attempt.id ||
    (attempt.checkout_id && attempt.checkout_id !== checkout.id)
  )
    throw new AppError("conflict", "Airwallex checkout does not match this request.");
  await callPhase2Function("save_airwallex_checkout", {
    p_attempt_id: attempt.id,
    p_checkout_id: checkout.id,
    p_closed: checkout.status === "CANCELLED" || checkout.status === "EXPIRED",
  });
}

const statuses = {
  IN_TRIAL: "trialing",
  ACTIVE: "active",
  UNPAID: "unpaid",
  CANCELLED: "canceled",
  PENDING: "incomplete",
} as const;

function verifySubscriptionCheckout(attempt: Attempt, subscription: Subscription) {
  if (
    subscription.metadata.auralign_attempt_id !== attempt.id ||
    subscription.legal_entity_id !== required("AIRWALLEX_LEGAL_ENTITY_ID") ||
    subscription.linked_payment_account_id !== required("AIRWALLEX_LINKED_PAYMENT_ACCOUNT_ID")
  )
    throw new AppError("conflict", "Airwallex subscription does not match this checkout.");
}

async function syncSubscription(attempt: Attempt, subscription: Subscription) {
  verifySubscriptionCheckout(attempt, subscription);
  const trialStarts = subscription.trial_starts_at;
  const trialEnds = subscription.trial_ends_at;
  const trialing = subscription.status === "IN_TRIAL";
  const periodStarts = trialing ? trialStarts : subscription.current_period_starts_at;
  const periodEnds = trialing ? trialEnds : subscription.current_period_ends_at;
  const hasPeriod = periodStarts && periodEnds && Date.parse(periodStarts) < Date.parse(periodEnds);
  if ((trialing || subscription.status === "ACTIVE") && !hasPeriod)
    throw new AppError("internal_error", "Airwallex has not confirmed the subscription dates.");

  await callPhase2Function("sync_airwallex_subscription", {
    p_attempt_id: attempt.id,
    p_state: {
      id: subscription.id,
      customer_id: subscription.billing_customer_id,
      status: statuses[subscription.status],
      updated_at: subscription.updated_at,
      trial_start: trialStarts ?? null,
      trial_end: trialEnds ?? null,
      period_start: hasPeriod ? periodStarts : null,
      period_end: hasPeriod ? periodEnds : null,
      cancel_at_period_end: subscription.cancel_at_period_end,
      cancelled_at:
        subscription.status === "CANCELLED"
          ? (subscription.ends_at ?? subscription.updated_at)
          : null,
    },
  });
}

async function reconcileCheckout(attempt: Attempt, checkout: Checkout) {
  await saveCheckout(attempt, checkout);
  if (checkout.status !== "COMPLETED") return;
  const subscription = await retrieveSubscription(providerId.parse(checkout.subscription_id));
  await syncSubscription(attempt, subscription);
}

export async function getAirwallexCheckoutTerms(userId: string) {
  const [entitlement] = await phase2.checkEntitlement(userId);
  if (entitlement?.eligible) return { status: "existing" } as const;
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("free_trial_used_at")
    .eq("id", userId)
    .abortSignal(AbortSignal.timeout(10_000))
    .maybeSingle();
  if (error || !data) throw new AppError("internal_error", "Billing profile is unavailable.");
  return { status: "available", trial: data.free_trial_used_at === null } as const;
}

export async function startAirwallexCheckout(
  userId: string,
  expectedTrial: boolean,
  requestUrl?: string,
) {
  phase2DatabaseConfig();
  const priceId = providerId.parse(required("AIRWALLEX_PRICE_MONTHLY"));
  const origin = appOrigin(requestUrl);
  const legalEntityId = required("AIRWALLEX_LEGAL_ENTITY_ID");
  const accountId = required("AIRWALLEX_LINKED_PAYMENT_ACCOUNT_ID");
  required("AIRWALLEX_WEBHOOK_SECRET");
  await verifyMonthlyPrice(priceId);
  for (let retry = 0; retry < 2; retry++) {
    const attempt = attemptSchema.nullable().parse(
      await callPhase2Function("reserve_airwallex_checkout", {
        p_user_id: userId,
        p_price_id: priceId,
      }),
    );
    if (!attempt) return { status: "existing" } as const;

    if (Boolean(attempt.trial_end) !== expectedTrial) return { status: "terms_changed" } as const;
    if (attempt.price_id !== priceId && !attempt.checkout_id)
      throw new AppError("conflict", "The configured price changed during checkout.");

    const checkout = attempt.checkout_id
      ? await retrieveCheckout(attempt.checkout_id)
      : checkoutSchema.parse(
          await billingRequest(checkoutPath + "/create", {
            request_id: attempt.id,
            mode: "SUBSCRIPTION",
            ui_mode: "HOSTED",
            legal_entity_id: legalEntityId,
            linked_payment_account_id: accountId,
            line_items: [{ price_id: priceId, quantity: 1 }],
            metadata: { auralign_attempt_id: attempt.id },
            subscription_data: {
              metadata: { auralign_attempt_id: attempt.id },
              ...(attempt.trial_end ? { trial_ends_at: attempt.trial_end } : {}),
            },
            payment_options: { payment_method_types: ["card", "applepay", "googlepay"] },
            success_url: origin + "/pay?checkout=" + attempt.id,
            back_url: origin + "/pay",
          }),
        );
    await reconcileCheckout(attempt, checkout);
    if (checkout.status === "COMPLETED") return { status: "pending", id: attempt.id } as const;
    if (checkout.status === "ACTIVE" && checkout.url) {
      if (attempt.price_id !== priceId)
        throw new AppError("conflict", "An earlier checkout is still open at the previous price.");
      const redirect = new URL(checkout.url);
      if (
        redirect.protocol !== "https:" ||
        redirect.username ||
        redirect.password ||
        !redirect.hostname.endsWith(".airwallex.com")
      )
        throw new AppError("internal_error", "Airwallex returned an invalid checkout URL.");
      return { status: "redirect", url: redirect.href } as const;
    }
  }
  throw new AppError("internal_error", "Airwallex could not start checkout.");
}

export async function confirmAirwallexCheckout(userId: string, id: string) {
  const attempt = await getAttempt(id, userId);
  if (!attempt?.checkout_id) return "unavailable";
  const checkout = await retrieveCheckout(attempt.checkout_id);
  await reconcileCheckout(attempt, checkout);
  if (checkout.status !== "COMPLETED") return "unavailable";
  const [entitlement] = await phase2.checkEntitlement(userId);
  return entitlement?.eligible ? "confirmed" : "pending";
}

export async function reconcileAirwallexEvent(
  name: string,
  data: { id: string; subscription_id?: string | null | undefined },
) {
  if (name === "billing_checkout.completed" || name === "billing_checkout.cancelled") {
    const checkout = await retrieveCheckout(data.id);
    const attemptId = checkout.metadata?.auralign_attempt_id;
    if (!attemptId) return;
    const attempt = await getAttempt(attemptId);
    if (attempt) await reconcileCheckout(attempt, checkout);
    return;
  }

  const subscriptionId = name.startsWith("subscription.") ? data.id : data.subscription_id;
  if (!subscriptionId) return;
  const raw = await billingRequest(subscriptionPath + "/" + providerId.parse(subscriptionId));
  const metadata = subscriptionSchema.pick({ metadata: true }).safeParse(raw);
  if (!metadata.success) return;
  const subscription = subscriptionSchema.parse(raw);
  const attempt = await getAttempt(subscription.metadata.auralign_attempt_id);
  if (!attempt?.checkout_id) return; // Checkout completion reconciles early subscription events.
  const checkout = await retrieveCheckout(attempt.checkout_id);
  if (checkout.status === "COMPLETED" && checkout.subscription_id === subscription.id)
    await syncSubscription(attempt, subscription);
}

export async function cancelAirwallexAtPeriodEnd(userId: string, id: string) {
  const path = subscriptionPath + "/" + providerId.parse(id);
  const current = await retrieveSubscription(id);
  const attempt = await getAttempt(current.metadata.auralign_attempt_id, userId);
  if (!attempt?.checkout_id || current.id !== id)
    throw new AppError("conflict", "Airwallex checkout is unavailable.");
  verifySubscriptionCheckout(attempt, current);
  const updated =
    current.cancel_at_period_end || current.status === "CANCELLED"
      ? current
      : subscriptionSchema.parse(
          await billingRequest(path + "/update", {
            request_id: crypto.randomUUID(),
            cancel_at_period_end: true,
          }),
        );
  if (updated.id !== id || (!updated.cancel_at_period_end && updated.status !== "CANCELLED"))
    throw new AppError("internal_error", "Airwallex has not confirmed the cancellation.");
  await syncSubscription(attempt, updated);
}
