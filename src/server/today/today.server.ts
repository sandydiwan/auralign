import { supabaseAdmin as db } from "../../integrations/supabase/client.server";
import type { Json } from "../../integrations/supabase/types";
import { z } from "zod";
import { required } from "../astrology/planets.server";
import { reserveAstrologyQuota } from "../astrology/quota.server";
import { callPhase2Function, phase2DatabaseConfig } from "../phase2/database.server";
import { logApiUsage } from "../phase2/logging.server";
import { phase2 } from "../phase2/operations.server";
import { dashaRequest, normalizeDashas } from "./dashas";
import { loadMoonTransit } from "./moon-transit.server";
import { currentAstrologyTime, dailyPrediction } from "./prediction";
import {
  dailyOpenAiConfig,
  fetchRunningDashas,
  generateDailyPrediction,
  prepareDailyPrompt,
  type ProviderUsage,
} from "./providers.server";

const settings = { observation_point: "geocentric", ayanamsha: "lahiri", language: "en" } as const;
const cacheVersion = `running-v1-${settings.ayanamsha}-${settings.observation_point}-birth-offset`;
const provider = "free_astrology_api";
const timeout = () => AbortSignal.timeout(10_000);

type Unavailable =
  | "ineligible"
  | "unavailable"
  | "pending"
  | "attempt_used"
  | "retry_available"
  | "missing_birth"
  | "unknown_time"
  | "missing_chart"
  | "missing_prompt"
  | "calls_disabled"
  | "limited"
  | "astrology_failed"
  | "openai_failed"
  | "invalid_output"
  | "save_failed";
type Reservation =
  | { status: Unavailable }
  | { status: "ready"; chart_id: string }
  | {
      status: "completed";
      prediction: Json;
      date: string;
      display_name: string | null;
    }
  | {
      status: "claimed";
      id: string;
      token: string;
      reference: string;
      timezone: string;
      date: string;
      birth_id: string;
      chart_id: string;
      display_name: string | null;
    };

type Claim = Extract<Reservation, { status: "claimed" }>;

function check<T>({ data, error }: { data: T; error: unknown }) {
  if (error) throw new Error("Today data unavailable.");
  return data;
}

async function activePackageName(userId: string) {
  const [entitlement] = await phase2.checkEntitlement(userId);
  if (!entitlement?.eligible || !entitlement.subscription_id) return null;
  const subscription = check(
    await db
      .from("subscriptions")
      .select("plan_prices!inner(plans!inner(name))")
      .eq("user_id", userId)
      .eq("id", entitlement.subscription_id)
      .abortSignal(timeout())
      .maybeSingle(),
  );
  return subscription?.plan_prices.plans.name.trim() || null;
}

async function present(userId: string, row: Extract<Reservation, { status: "completed" }>) {
  const parsed = dailyPrediction.safeParse(row.prediction);
  if (!parsed.success) return { status: "invalid_output" } as const;
  return {
    status: "completed",
    prediction: parsed.data,
    date: row.date,
    displayName: row.display_name,
    packageName: await activePackageName(userId).catch(() => null),
  } as const;
}

const planet = z.enum([...required, "Uranus", "Neptune", "Pluto"]);
const house = z.number().int().min(1).max(12);
const sign = z.enum([
  "Aries",
  "Taurus",
  "Gemini",
  "Cancer",
  "Leo",
  "Virgo",
  "Libra",
  "Scorpio",
  "Sagittarius",
  "Capricorn",
  "Aquarius",
  "Pisces",
]);
const placement = z.object({ planet, house, sign, retrograde: z.enum(["Y", "N"]) });
const legacyPlacement = z
  .object({
    name: planet,
    house_number: house,
    zodiac_sign_name: sign,
    isRetro: z.boolean(),
  })
  .transform((row) => ({
    planet: row.name,
    house: row.house_number,
    sign: row.zodiac_sign_name,
    retrograde: row.isRetro ? ("Y" as const) : ("N" as const),
  }));
const natalPlacements = z.array(z.union([placement, legacyPlacement])).refine((rows) => {
  const planets = new Set(rows.map((row) => row.planet));
  return planets.size === rows.length && required.every((name) => planets.has(name));
});

function natalInput(placementsText: string) {
  return natalPlacements.parse(JSON.parse(placementsText));
}

async function runningDashas(
  birth: Parameters<typeof dashaRequest>[0] & { id: string },
  instant: Date,
  observe: (data: ProviderUsage) => void,
) {
  const payload = dashaRequest(birth, settings, instant);
  const reference = new Date(Math.floor(instant.getTime() / 1000) * 1000);
  const cache = check(
    await db
      .from("user_dashas")
      .select("running_response")
      .eq("birth_detail_id", birth.id)
      .eq("api_provider", provider)
      .eq("dasha_system", "Vimshottari")
      .eq("calculation_version", cacheVersion)
      .lte("running_valid_from", reference.toISOString())
      .gt("running_valid_until", reference.toISOString())
      .abortSignal(timeout())
      .maybeSingle(),
  );
  if (cache?.running_response) {
    try {
      return {
        status: "ok",
        snapshot: normalizeDashas(cache.running_response, reference, payload.timezone),
      } as const;
    } catch {
      /* Recheck the provider if existing cache data is invalid. */
    }
  }
  if (!(await reserveAstrologyQuota())) return { status: "limited" } as const;
  const raw = await fetchRunningDashas(payload, observe);
  const snapshot = normalizeDashas(raw, reference, payload.timezone);
  check(
    await db
      .from("user_dashas")
      .upsert(
        {
          birth_detail_id: birth.id,
          api_provider: provider,
          dasha_system: "Vimshottari",
          calculation_version: cacheVersion,
          calculated_at: instant.toISOString(),
          maha_dashas: { lord: snapshot.dasha["maha_dasa"] },
          maha_antar_dashas: { lord: snapshot.dasha["antar_dasa"] },
          running_response: raw,
          running_valid_from: snapshot.validFrom,
          running_valid_until: snapshot.validUntil,
        },
        { onConflict: "birth_detail_id,dasha_system,api_provider,calculation_version" },
      )
      .abortSignal(timeout()),
  );
  return { status: "ok", snapshot } as const;
}

export async function loadToday(
  userId: string,
  sessionId: string,
  timezone: string,
  retry: boolean,
  statusOnly = false,
) {
  if (phase2DatabaseConfig().url !== "http://127.0.0.1:54321")
    return { status: "unavailable" } as const;
  const reserve = (claim: boolean) =>
    callPhase2Function<Reservation>("reserve_today_prediction", {
      p_user_id: userId,
      p_timezone: timezone,
      p_claim: claim,
      p_retry: retry,
    });
  const initial = await reserve(false);
  if (initial.status === "completed") return present(userId, initial);
  if (initial.status !== "ready")
    return { status: initial.status === "claimed" ? "unavailable" : initial.status } as const;
  if (statusOnly) return { status: "unavailable" } as const;
  const chart = check(
    await db
      .from("astrology_charts")
      .select("placements_text")
      .eq("id", initial.chart_id)
      .abortSignal(timeout())
      .maybeSingle(),
  );
  let natal;
  try {
    if (!chart) return { status: "missing_chart" } as const;
    natal = natalInput(chart.placements_text);
  } catch {
    return { status: "missing_chart" } as const;
  }

  const record = check(
    await db
      .from("ai_prompt_templates")
      .select("*")
      .eq("prompt_code", "daily_prediction")
      .eq("is_active", true)
      .abortSignal(timeout())
      .maybeSingle(),
  );
  let prompt;
  try {
    prompt = prepareDailyPrompt(record);
  } catch {
    return { status: "missing_prompt" } as const;
  }

  if (process.env["TODAY_LIVE_PROVIDERS"] !== "approved-local-only")
    return { status: "calls_disabled" } as const;
  let config;
  try {
    config = dailyOpenAiConfig();
  } catch {
    return { status: "missing_prompt" } as const;
  }

  const claim = await reserve(true);
  if (claim.status === "completed") return present(userId, claim);
  if (claim.status !== "claimed")
    return { status: claim.status === "ready" ? "unavailable" : claim.status } as const;
  const advance = (row: Claim, action: string, extra = {}) =>
    callPhase2Function<boolean>("advance_today_prediction", {
      p_user_id: userId,
      p_id: row.id,
      p_token: row.token,
      p_action: action,
      ...extra,
    });

  async function log(
    operation: "running_dashas" | "daily_prediction",
    started: number,
    metadata: ProviderUsage,
    errorCode?: string,
  ) {
    const id = await logApiUsage({
      userId,
      sessionId,
      provider: operation === "running_dashas" ? provider : "openai",
      operation,
      model: metadata.model ?? (operation === "running_dashas" ? cacheVersion : prompt!.model),
      status: errorCode ? "failure" : "success",
      durationMs: Date.now() - started,
      requestId: metadata.requestId ?? null,
      httpStatus: metadata.httpStatus ?? null,
      inputTokens: metadata.usage?.prompt_tokens ?? null,
      outputTokens: metadata.usage?.completion_tokens ?? null,
      errorCode: errorCode ?? null,
    });
    if (metadata.usage)
      await db
        .from("api_usage_logs")
        .update({ total_tokens: metadata.usage.total_tokens })
        .eq("id", id)
        .abortSignal(timeout());
  }

  let completed = false;
  try {
    if (claim.chart_id !== initial.chart_id) return { status: "missing_chart" } as const;
    const birth = check(
      await db
        .from("birth_details")
        .select("*")
        .eq("id", claim.birth_id)
        .eq("user_id", userId)
        .eq("is_current", true)
        .abortSignal(timeout())
        .maybeSingle(),
    );
    if (!birth?.birth_time_known)
      return { status: birth ? "unknown_time" : "missing_birth" } as const;
    const instant = new Date(claim.reference);
    const current = currentAstrologyTime(instant, claim.timezone);
    const dashaMetrics: ProviderUsage = {};
    const started = Date.now();
    let dashas;
    try {
      dashas = await runningDashas(birth, instant, (metrics) =>
        Object.assign(dashaMetrics, metrics),
      );
      if (dashaMetrics.httpStatus !== undefined)
        await log("running_dashas", started, dashaMetrics).catch(() => undefined);
    } catch {
      await log("running_dashas", started, dashaMetrics, "astrology_failed").catch(() => undefined);
      return { status: "astrology_failed" } as const;
    }
    if (dashas.status === "limited") return dashas;
    const { dasha, dasha_valid_until } = dashas.snapshot;
    const transit = await loadMoonTransit().catch(() => null);
    if (!transit) return { status: "astrology_failed" } as const;
    const moon_transit = {
      sign: transit.moon_zodiac,
      observed_at: transit.timestamp,
      zodiac_type: "sidereal",
      ayanamsha: "lahiri",
    };
    const input = { current, natal, dasha, dasha_valid_until, moon_transit };
    if (
      !(await advance(claim, "openai", {
        p_input: input,
        p_prompt_version: prompt.version,
        p_model: prompt.model,
      }))
    )
      return { status: "save_failed" } as const;

    const modelMetrics: ProviderUsage = {};
    const generationStarted = Date.now();
    const result = await generateDailyPrediction(prompt, input, config, (metrics) =>
      Object.assign(modelMetrics, metrics),
    ).catch(() => ({ status: "openai_failed" }) as const);
    if (result.status !== "completed") {
      await log("daily_prediction", generationStarted, modelMetrics, result.status).catch(
        () => undefined,
      );
      return { status: result.status } as const;
    }
    await log("daily_prediction", generationStarted, modelMetrics).catch(() => undefined);
    if (
      !(await advance(claim, "complete", {
        p_prediction: result.prediction,
        p_model: result.model,
      }))
    )
      return { status: "save_failed" } as const;
    completed = true;
    return {
      status: "completed",
      prediction: result.prediction,
      date: claim.date,
      displayName: claim.display_name,
      packageName: await activePackageName(userId).catch(() => null),
    } as const;
  } catch {
    return { status: "save_failed" } as const;
  } finally {
    if (!completed) await advance(claim, "fail").catch(() => undefined);
  }
}
