import { supabaseAdmin } from "../../integrations/supabase/client.server";
import { phase2DatabaseConfig } from "./database.server";
import { AppError } from "./errors";
import { normalizePlanetsResponse } from "../astrology/planets.server";
import { phase2 } from "./operations.server";

async function loadPackageForBilling(userId: string) {
  const [entitlement] = await phase2.checkEntitlement(userId);
  if (!entitlement?.eligible || !entitlement.subscription_id || !entitlement.period_end)
    return null;

  const { data, error } = await supabaseAdmin
    .from("subscriptions")
    .select("airwallex_subscription_id,cancel_at_period_end,plan_prices!inner(plans!inner(name))")
    .eq("user_id", userId)
    .eq("id", entitlement.subscription_id)
    .abortSignal(AbortSignal.timeout(10_000))
    .maybeSingle();
  if (error || !data) throw new AppError("internal_error", "Current package could not be loaded.");
  return {
    id: entitlement.subscription_id,
    name: data.plan_prices.plans.name,
    periodEnd: entitlement.period_end,
    renews: !data.cancel_at_period_end,
    airwallexId: data.airwallex_subscription_id,
  };
}

export async function loadCurrentPackage(userId: string) {
  const current = await loadPackageForBilling(userId);
  if (!current) return null;
  const { id, name, periodEnd, renews } = current;
  return { id, name, periodEnd, renews };
}

export async function schedulePackageCancellation(
  userId: string,
  subscriptionId: string,
  details: { reason: string | null; feedback: string },
) {
  const billingPackage = await loadPackageForBilling(userId);
  if (billingPackage?.id !== subscriptionId) return null;
  const { airwallexId, ...currentPackage } = billingPackage;
  if (!currentPackage.renews) return currentPackage;

  if (airwallexId) {
    const { cancelAirwallexAtPeriodEnd } = await import("./airwallex.server");
    await cancelAirwallexAtPeriodEnd(userId, airwallexId);
    const confirmed = await loadCurrentPackage(userId);
    if (confirmed?.id !== subscriptionId) return null;
    if (confirmed.renews)
      throw new AppError("internal_error", "Airwallex cancellation could not be confirmed.");
    const { error } = await supabaseAdmin
      .from("subscriptions")
      .update({
        cancellation_reason: details.reason,
        cancellation_feedback: details.feedback || null,
      })
      .eq("user_id", userId)
      .eq("id", subscriptionId)
      .abortSignal(AbortSignal.timeout(10_000));
    if (error) console.error("Airwallex cancellation feedback could not be saved");
    return confirmed;
  }

  const { data, error } = await supabaseAdmin
    .from("subscriptions")
    .update({
      cancel_at_period_end: true,
      cancellation_reason: details.reason,
      cancellation_feedback: details.feedback || null,
    })
    .eq("user_id", userId)
    .eq("id", subscriptionId)
    .eq("cancel_at_period_end", false)
    .in("status", ["active", "trialing"])
    .select("id")
    .abortSignal(AbortSignal.timeout(10_000))
    .maybeSingle();
  if (error) throw new AppError("internal_error", "Cancellation could not be saved.");
  if (data) return { ...currentPackage, renews: false };
  const latest = await loadCurrentPackage(userId);
  return latest?.id === subscriptionId && !latest.renews ? latest : null;
}

export async function loadPersonalDetails(userId: string) {
  phase2DatabaseConfig();
  const signal = AbortSignal.timeout(10_000);
  const [profile, birth] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .abortSignal(signal)
      .maybeSingle(),
    supabaseAdmin
      .from("birth_details")
      .select("id,birth_date,birth_city,birth_country,birth_time,birth_time_known")
      .eq("user_id", userId)
      .eq("is_current", true)
      .abortSignal(signal)
      .maybeSingle(),
  ]);
  if (profile.error || birth.error)
    throw new AppError("internal_error", "Personal details could not be loaded.");
  let signs: { rising: string; moon: string } | null = null;
  if (birth.data) {
    try {
      const { data } = await supabaseAdmin
        .from("astrology_charts")
        .select("api_response")
        .eq("birth_detail_id", birth.data.id)
        .eq("chart_type", "D1")
        .order("created_at", { ascending: false })
        .limit(1)
        .abortSignal(signal)
        .maybeSingle();
      if (data) {
        const placements = normalizePlanetsResponse(data.api_response);
        const rising = placements.find(({ name }) => name === "Ascendant")?.zodiac_sign_name;
        const moon = placements.find(({ name }) => name === "Moon")?.zodiac_sign_name;
        if (rising && moon) signs = { rising, moon };
      }
    } catch {
      // A missing or invalid chart leaves the signs unavailable.
    }
  }
  return {
    name: profile.data?.display_name?.trim() || null,
    signs,
    birth: birth.data && {
      date: birth.data.birth_date,
      place: [birth.data.birth_city, birth.data.birth_country].filter(Boolean).join(", "),
      time: birth.data.birth_time_known ? birth.data.birth_time : null,
    },
  };
}

/** Permanent palm output is account-owned and remains available after temporary session expiry. */
export async function loadLatestPalmScan(userId: string) {
  phase2DatabaseConfig();
  const { data, error } = await supabaseAdmin
    .from("palm_scan_results")
    .select("id,created_at,engine_version,hand_side,result")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .abortSignal(AbortSignal.timeout(10_000))
    .maybeSingle();
  if (error) throw new AppError("internal_error", "Palm scan status could not be loaded.");
  return data;
}

/** The caller supplies a verified Auth user ID. */
export async function ensureProfile(userId: string, displayName?: string) {
  phase2DatabaseConfig();
  const { error } = await supabaseAdmin
    .from("profiles")
    .upsert(
      { id: userId, ...(displayName ? { display_name: displayName } : {}) },
      { onConflict: "id", ignoreDuplicates: true, defaultToNull: false },
    )
    .abortSignal(AbortSignal.timeout(10_000));
  if (error) throw new AppError("internal_error", "Could not prepare your profile.");
  if (!displayName) return;

  const { error: nameError } = await supabaseAdmin
    .from("profiles")
    .update({ display_name: displayName })
    .eq("id", userId)
    .is("display_name", null)
    .abortSignal(AbortSignal.timeout(10_000));
  if (nameError) throw new AppError("internal_error", "Could not prepare your profile.");
}
