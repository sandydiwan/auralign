import { AppError } from "./errors";

export type Phase2Function =
  | "claim_cosmic_generation"
  | "finish_cosmic_generation"
  | "reserve_astrology_request"
  | "save_birth_details"
  | "complete_onboarding"
  | "create_application_session"
  | "validate_application_session"
  | "bind_authenticated_session"
  | "revoke_application_session"
  | "cleanup_expired_sessions"
  | "consume_rate_limit"
  | "save_temporary_palm_analysis"
  | "get_temporary_palm_analysis"
  | "is_authenticated_session_active"
  | "check_subscription_entitlement"
  | "initialize_usage_period"
  | "activate_free_trial"
  | "reserve_airwallex_checkout"
  | "get_airwallex_checkout"
  | "save_airwallex_checkout"
  | "sync_airwallex_subscription"
  | "reserve_aura_question"
  | "complete_aura_question"
  | "release_aura_question"
  | "record_aura_clarification"
  | "renew_aura_question_reservation"
  | "cleanup_expired_reservations"
  | "reserve_daily_prediction"
  | "reserve_today_prediction"
  | "advance_today_prediction"
  | "complete_daily_prediction"
  | "log_api_usage"
  | "log_security_event"
  | "cleanup_phase2_logs"
  | "cleanup_abandoned_predictions"
  | "cleanup_temporary_palm_analyses";

const CONFIRMED_PROJECT = "bkgqzeyqlobiopysfmgr.supabase.co";

export function phase2DatabaseConfig() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  let approvedLocal = false;
  try {
    const parsed = new URL(url ?? "");
    const validatedLocal =
      process.env["AURALIGN_DEV_AUTH_TEST_ALLOWED"] === "local-only" && parsed.port === "54321";
    const disposableBrowserFixture =
      process.env["AURALIGN_PHASE17J_DISPOSABLE"] === "auralign_phase17j_disposable" &&
      Reflect.get(globalThis, Symbol.for("auralign.phase17j.provider-fixture")) === true &&
      parsed.href === "http://127.0.0.1:55421/";
    approvedLocal =
      process.env["NODE_ENV"] === "development" &&
      (validatedLocal || disposableBrowserFixture) &&
      parsed.protocol === "http:" &&
      parsed.hostname === "127.0.0.1" &&
      !parsed.username &&
      !parsed.password;
  } catch {
    /* invalid URL is rejected below */
  }
  if (!url || !key || (!approvedLocal && new URL(url).hostname !== CONFIRMED_PROJECT)) {
    throw new AppError("internal_error", "Server database configuration is unavailable.");
  }
  return { url: url.replace(/\/+$/, ""), key, approvedLocal };
}

/** Server-only, parameterized RPC boundary. Never import from browser screen modules. */
export async function callPhase2Function<T>(
  name: Phase2Function,
  args: Record<string, unknown>,
): Promise<T> {
  const { url, key } = phase2DatabaseConfig();
  const started = Date.now();
  const deadline = AbortSignal.timeout(15_000);
  try {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: key,
        ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: deadline,
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;
      const sqlState = body?.code;
      if (sqlState === "PZ006" || sqlState === "22023") {
        console.error("Phase 2 database RPC rejected values", {
          operation: name,
          databaseHost: new URL(url).hostname,
          status: response.status,
          sqlState,
          providerMessage: body?.message?.slice(0, 160),
        });
      }
      if (sqlState === "PZ001") throw new AppError("unauthorized", "Sign in to continue.");
      if (sqlState === "PZ002" && name === "get_temporary_palm_analysis")
        throw new AppError("not_found", "Temporary reading is unavailable.");
      if (sqlState === "PZ002")
        throw new AppError("forbidden", "The requested record is unavailable.");
      if (sqlState === "PZ003")
        throw new AppError("subscription_required", "An active trial or subscription is required.");
      if (sqlState === "PZ004")
        throw new AppError("quota_exceeded", "No questions remain in this usage period.");
      if (sqlState === "PZ005")
        throw new AppError("conflict", "This request conflicts with an existing operation.");
      if (sqlState === "PZ006" && name === "save_temporary_palm_analysis")
        throw new AppError(
          "internal_error",
          "The palm reading was created but could not be saved. Please retry the scan.",
        );
      if (sqlState === "PZ006" || sqlState === "22023")
        throw new AppError("validation_error", "Some submitted values are invalid.");
      if (sqlState === "PZ007")
        throw new AppError("rate_limited", "Please wait before trying again.");
      if (sqlState === "42501") throw new AppError("forbidden", "This operation is not allowed.");
      console.error("Phase 2 database RPC failed", { name, status: response.status, sqlState });
      throw new AppError("internal_error", "The request could not be completed.");
    }

    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (error) {
    if (deadline.aborted || (error instanceof Error && error.name === "TimeoutError")) {
      console.error("Database operation timed out", {
        operation: name,
        elapsedMs: Date.now() - started,
        host: new URL(url).hostname,
      });
    }
    throw error;
  }
}
