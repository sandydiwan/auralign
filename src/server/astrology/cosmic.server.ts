import { supabaseAdmin as db } from "../../integrations/supabase/client.server";
import type { Json } from "../../integrations/supabase/types";
import { callPhase2Function, phase2DatabaseConfig } from "../phase2/database.server";
import { logApiUsage } from "../phase2/logging.server";
import { reserveAstrologyQuota } from "./quota.server";
import { cosmicReportSchema, generateCosmicReport } from "./cosmic-report.server";
import {
  fetchAstrologyChart, normalizePlanetsResponse, normalizeDivisionalResponse, required,
  type ChartType, type CalculationSettings,
} from "./planets.server";

const settings = { observation_point: "geocentric", ayanamsha: "lahiri", language: "en" } satisfies CalculationSettings;
const version = `vedic-${settings.ayanamsha}-${settings.observation_point}-v1`;
const provider = "free_astrology_api";
const timeout = () => AbortSignal.timeout(10_000);

function check<T>(response: { data: T; error: unknown }) {
  if (response.error) throw new Error("Could not load Cosmic data.");
  return response.data;
}

function chartData(type: ChartType, raw: Json) {
  const placements = type === "D1" ? normalizePlanetsResponse(raw) : normalizeDivisionalResponse(raw);
  return placements.filter(({ name }) => (required as readonly string[]).includes(name));
}

export async function loadCosmic(userId: string, sessionId: string, operation: ChartType | "report") {
  if (phase2DatabaseConfig().url !== "http://127.0.0.1:54321") throw new Error("Cosmic generation requires local development.");
  const birth = check(await db.from("birth_details").select("*").eq("user_id", userId)
    .eq("is_current", true).abortSignal(timeout()).maybeSingle());
  if (!birth) return { status: "missing_birth" } as const;
  if (!birth.birth_time_known) return { status: "unknown_time" } as const;
  const type = operation === "report" ? "D1" : operation;
  const readChart = async () => check(await db.from("astrology_charts").select("*")
    .eq("birth_detail_id", birth.id).eq("chart_type", type).eq("calculation_version", version)
    .eq("api_provider", provider).abortSignal(timeout()).maybeSingle());
  const readReport = async (chartId: string) => check(await db.from("cosmic_reports").select("*")
    .eq("birth_detail_id", birth.id).eq("natal_chart_id", chartId).eq("locale", "en").abortSignal(timeout()).maybeSingle());
  const formatChart = (row: NonNullable<Awaited<ReturnType<typeof readChart>>>) => {
    if (!row.calculation_settings || typeof row.calculation_settings !== "object" || Array.isArray(row.calculation_settings) ||
        Object.entries(settings).some(([key, value]) => (row.calculation_settings as Record<string, Json>)[key] !== value)) {
      throw new Error("Stored chart settings do not match.");
    }
    return {
      status: "chart", placements: chartData(type, row.api_response),
      birth: { date: birth.birth_date, time: birth.birth_time, city: birth.birth_city, country: birth.birth_country },
    } as const;
  };
  const chart = await readChart();
  if (operation !== "report" && chart) return formatChart(chart);
  if (operation === "report" && !chart) return { status: "pending" } as const;
  const existingReport = operation === "report" && chart ? await readReport(chart.id) : null;
  if (existingReport?.status === "completed") {
    return { status: "report", birthDetailId: birth.id, report: cosmicReportSchema.parse(existingReport.report) } as const;
  }

  const key = `${birth.id}:${operation}:${version}`;
  const lease = await callPhase2Function<string | null>("claim_cosmic_generation", { p_key: key });
  if (!lease) return { status: "pending" } as const;
  let done = false;
  try {
    if (operation !== "report") {
      const raced = await readChart();
      if (raced) {
        done = true;
        return formatChart(raced);
      }
      if (!(await reserveAstrologyQuota())) {
        done = true;
        return { status: "limited" } as const;
      }
      const started = Date.now();
      const result = await fetchAstrologyChart(type, birth, settings).then(async (value) => {
        await logApiUsage({ userId, sessionId, provider, operation: type, model: version, status: "success", durationMs: Date.now() - started }).catch(() => undefined);
        return value;
      }, async (error: unknown) => {
        await logApiUsage({ userId, sessionId, provider, operation: type, model: version, status: "failure", errorCode: "chart_request_failed", durationMs: Date.now() - started }).catch(() => undefined);
        throw error;
      });
      const saved = check(await db.from("astrology_charts").insert({
        birth_detail_id: birth.id, chart_type: type, calculation_version: version,
        api_provider: provider, calculation_settings: settings, api_response: result.raw,
        placements: result.placements,
        placements_text: JSON.stringify(result.placements.map((placement) => ({
          planet: placement.name,
          house: placement.house_number,
          sign: placement.zodiac_sign_name,
          retrograde: placement.isRetro ? "Y" : "N",
        }))),
      }).select("*").abortSignal(timeout()).single());
      if (!saved) throw new Error("Chart was not saved.");
      done = true;
      return formatChart(saved);
    }
    if (!chart) throw new Error("Natal chart unavailable.");
    const raced = await readReport(chart.id);
    if (raced?.status === "completed") {
      done = true;
      return { status: "report", birthDetailId: birth.id, report: cosmicReportSchema.parse(raced.report) } as const;
    }
    const prompt = check(await db.from("ai_prompt_templates").select("*").eq("prompt_code", "cosmic_report")
      .eq("is_active", true).abortSignal(timeout()).maybeSingle());
    if (!prompt) throw new Error("Cosmic prompt unavailable.");
    const started = Date.now();
    const result = await generateCosmicReport(prompt, normalizePlanetsResponse(chart.api_response)).catch(async (error: unknown) => {
      await logApiUsage({ userId, sessionId, provider: "openai", operation, model: prompt.model, status: "failure", errorCode: "report_request_failed", durationMs: Date.now() - started }).catch(() => undefined);
      throw error;
    });
    await logApiUsage({ userId, sessionId, provider: "openai", operation, model: result.model, status: "success",
      durationMs: Date.now() - started, requestId: result.requestId, inputTokens: result.usage?.prompt_tokens ?? null, outputTokens: result.usage?.completion_tokens ?? null,
    }).catch(() => undefined);
    const values = {
      birth_detail_id: birth.id, natal_chart_id: chart.id, locale: "en",
      prompt_version: prompt.version, ai_model: result.model, status: "completed",
      report: result.report, completed_at: new Date().toISOString(),
    };
    const write = raced
      ? db.from("cosmic_reports").update(values).eq("id", raced.id).neq("status", "completed")
      : db.from("cosmic_reports").insert(values);
    check(await write.select("id").abortSignal(timeout()).single());
    done = true;
    return { status: "report", birthDetailId: birth.id, report: result.report } as const;
  } finally {
    await callPhase2Function("finish_cosmic_generation", { p_key: key, p_lease: lease, p_done: done }).catch(() => undefined);
  }
}
