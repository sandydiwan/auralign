import { supabaseAdmin } from "../integrations/supabase/client.server";
import type { Database } from "../integrations/supabase/types";
import { AppError } from "../lib/app-error";
import { phase2 } from "../server/phase2/operations.server";
import { decideEntry } from "./decision";

function unavailable() {
  return new AppError("internal_error", "Your account could not be loaded. Please try again.");
}

type BirthSummary = Pick<
  Database["public"]["Tables"]["birth_details"]["Row"],
  "birth_date" | "birth_timezone"
>;

function isValidBirthRecord(record: BirthSummary | null) {
  if (!record || record.birth_date > new Date().toISOString().slice(0, 10)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: record.birth_timezone });
    return true;
  } catch {
    return false;
  }
}

async function hasDailyEntitlement(userId: string, subscriptionId: string) {
  const { data, error } = await supabaseAdmin
    .from("subscriptions")
    .select("plan_prices!inner(plans!inner(features))")
    .eq("user_id", userId)
    .eq("id", subscriptionId)
    .abortSignal(AbortSignal.timeout(10_000))
    .single();
  if (error || !data) throw unavailable();
  const features = data.plan_prices.plans.features;
  return (
    features !== null &&
    typeof features === "object" &&
    !Array.isArray(features) &&
    features["daily_predictions"] === true
  );
}

async function checkDailyAccess(userId: string) {
  const [entitlement] = await phase2.checkEntitlement(userId);
  if (!entitlement || typeof entitlement.eligible !== "boolean") throw unavailable();
  const subscriptionId = entitlement.eligible ? entitlement.subscription_id : null;
  if (entitlement.eligible && !subscriptionId) throw unavailable();
  return subscriptionId ? hasDailyEntitlement(userId, subscriptionId) : false;
}

export async function resolveAccountEntry(userId: string, target?: "today") {
  const [birth, entitled] = await Promise.all([
    supabaseAdmin
      .from("birth_details")
      .select("birth_date,birth_timezone")
      .eq("user_id", userId)
      .eq("is_current", true)
      .abortSignal(AbortSignal.timeout(10_000))
      .maybeSingle(),
    target === "today" ? checkDailyAccess(userId) : false,
  ]);
  if (birth.error) throw unavailable();

  // The schema enforces the remaining fields, including the noon convention for unknown time.
  const hasBirthDetails = isValidBirthRecord(birth.data);
  return decideEntry({ hasBirthDetails, hasDailyEntitlement: entitled });
}
