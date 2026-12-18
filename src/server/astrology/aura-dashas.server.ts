import { z } from "zod";
import { supabaseAdmin as db } from "../../integrations/supabase/client.server";
import { callPhase2Function } from "../phase2/database.server";
import { logApiUsage } from "../phase2/logging.server";
import { buildPlanetsRequest } from "./planets.server";

const provider = "astrologyapi";
const batchSize = 3;
const timeout = () => AbortSignal.timeout(10_000);
const lord = z.enum([
  "Sun",
  "Moon",
  "Mars",
  "Mercury",
  "Jupiter",
  "Venus",
  "Saturn",
  "Rahu",
  "Ketu",
]);
const period = z.object({ planet: lord, start: z.string(), end: z.string() });
const timeline = z.object({ dasha_period: z.array(period).length(9) });
const currentDashas = z.object({ major: timeline, minor: timeline, sub_minor: timeline });

function timestamp(value: string, offsetMinutes: number) {
  const match = /^(\d{1,2})-(\d{1,2})-(\d{4})\s+(\d{1,2}):(\d{1,2})$/.exec(value.trim());
  if (!match) throw new Error("Invalid AstrologyAPI period time.");
  const [, day, month, year, hour, minute] = match;
  const two = (part: string | undefined) => part!.padStart(2, "0");
  const wall = `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:00`;
  const utc = Date.parse(wall + "Z");
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 19) !== wall)
    throw new Error("Invalid AstrologyAPI calendar time.");
  return new Date(utc - offsetMinutes * 60_000).toISOString();
}

function parsePeriods(periods: z.infer<typeof period>[], offsetMinutes: number) {
  return periods.map(({ planet, start, end }) => {
    const from = timestamp(start, offsetMinutes);
    const until = timestamp(end, offsetMinutes);
    if (from >= until) throw new Error("Invalid AstrologyAPI period interval.");
    return { planet, from, until };
  });
}

function check<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new Error("Aura Dasha cache unavailable.");
  return result.data;
}

export async function cacheAuraDashas(userId: string, sessionId: string, birthDetailId: string) {
  const key = process.env["ACCESS_TOKEN"]?.trim();
  if (!key) return;
  const birth = check(
    await db
      .from("birth_details")
      .select("*")
      .eq("id", birthDetailId)
      .eq("user_id", userId)
      .eq("is_current", true)
      .abortSignal(timeout())
      .maybeSingle(),
  );
  if (!birth?.birth_time_known) return;
  const completed = check(
    await db
      .from("cosmic_reports")
      .select("id")
      .eq("birth_detail_id", birth.id)
      .eq("status", "completed")
      .limit(1)
      .abortSignal(timeout())
      .maybeSingle(),
  );
  if (!completed) return;

  const reference = new Date().toISOString();
  const horizon = new Date(reference);
  const month = horizon.getUTCMonth();
  horizon.setUTCFullYear(horizon.getUTCFullYear() + 3);
  if (horizon.getUTCMonth() !== month) horizon.setUTCDate(0);
  const through = horizon.toISOString();
  const cachedThrough = async () => {
    const rows = check(
      await db
        .from("user_dashas_aura")
        .select("sookshma_start_at,sookshma_end_at")
        .eq("birth_detail_id", birth.id)
        .lt("sookshma_start_at", through)
        .gt("sookshma_end_at", reference)
        .order("sookshma_start_at")
        .abortSignal(timeout()),
    );
    let cursor = reference;
    for (const row of rows ?? []) {
      if (new Date(row.sookshma_start_at).toISOString() > cursor) break;
      const end = new Date(row.sookshma_end_at).toISOString();
      if (end > cursor) cursor = end;
    }
    return cursor;
  };
  if ((await cachedThrough()) >= through) return;

  const workKey = `${birth.id}:aura-sookshma:astrologyapi`;
  const lease = await callPhase2Function<string | null>("claim_cosmic_generation", {
    p_key: workKey,
  });
  if (!lease) return;
  let done = false;
  const started = Date.now();
  try {
    let cursor = await cachedThrough();
    if (cursor >= through) {
      done = true;
      return;
    }
    const request = buildPlanetsRequest(birth, {
      observation_point: "geocentric",
      ayanamsha: "lahiri",
      language: "en",
    });
    const body = JSON.stringify({
      day: request.date,
      month: request.month,
      year: request.year,
      hour: request.hours,
      min: request.minutes,
      lat: request.latitude,
      lon: request.longitude,
      tzone: request.timezone,
    });
    const fetchDasha = async (path: string): Promise<unknown> => {
      const response = await fetch(`https://json.astrologyapi.com/v1/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-astrologyapi-key": key },
        body,
        redirect: "error",
        signal: timeout(),
      });
      if (!response.ok) throw new Error("AstrologyAPI Dasha request failed.");
      return response.json();
    };
    const current = currentDashas.parse(await fetchDasha("current_vdasha_all"));
    const parse = (list: z.infer<typeof period>[]) => parsePeriods(list, birth.utc_offset_minutes);
    type Period = ReturnType<typeof parse>[number];
    const major = parse(current.major.dasha_period);
    const currentAntar = parse(current.minor.dasha_period);
    const currentPratyantar = parse(current.sub_minor.dasha_period);
    const children = new Map<string, Period[]>();
    const atCursor = (list: Period[]) =>
      list.find(({ from, until }) => from <= cursor && cursor < until);
    const childAtCursor = async (path: string, parent: Period, currentList: Period[]) => {
      const within = (item: Period) => item.from >= parent.from && item.until <= parent.until;
      let list = children.get(path);
      if (!list) {
        list = currentList.every(within)
          ? currentList
          : parse(
              z
                .array(period)
                .length(9)
                .parse(await fetchDasha(path)),
            );
        children.set(path, list);
      }
      const child = atCursor(list);
      if (!child || !within(child)) throw new Error("AstrologyAPI child period unavailable.");
      return child;
    };
    for (let batch = 0; batch < batchSize && cursor < through; batch += 1) {
      const maha = atCursor(major);
      if (!maha) throw new Error("AstrologyAPI Maha Dasha unavailable for the requested date.");
      const mahaKey = maha.planet.toLowerCase();
      const antar = await childAtCursor(`sub_vdasha/${mahaKey}`, maha, currentAntar);
      const antarPath = `${mahaKey}/${antar.planet.toLowerCase()}`;
      const pratyantar = await childAtCursor(
        `sub_sub_vdasha/${antarPath}`,
        antar,
        currentPratyantar,
      );
      const path = `${antarPath}/${pratyantar.planet.toLowerCase()}`;
      const raw = z
        .array(period)
        .length(9)
        .parse(await fetchDasha(`sub_sub_sub_vdasha/${path}`));
      const periods = parsePeriods(raw, birth.utc_offset_minutes).sort((a, b) =>
        a.from.localeCompare(b.from),
      );
      if (
        new Set(periods.map(({ planet }) => planet)).size !== 9 ||
        periods[0]?.from !== pratyantar.from ||
        periods.at(-1)?.until !== pratyantar.until ||
        periods.some((item, index) => index > 0 && periods[index - 1]?.until !== item.from)
      ) {
        throw new Error("Incomplete AstrologyAPI Sookshma timeline.");
      }
      check(
        await db
          .from("user_dashas_aura")
          .upsert(
            periods.map((p) => ({
              birth_detail_id: birth.id,
              maha_dasa: maha.planet,
              maha_start_at: maha.from,
              maha_end_at: maha.until,
              antar_dasa: antar.planet,
              antar_start_at: antar.from,
              antar_end_at: antar.until,
              pratyantar_dasa: pratyantar.planet,
              pratyantar_start_at: pratyantar.from,
              pratyantar_end_at: pratyantar.until,
              sookshma_antar_dasa: p.planet,
              sookshma_start_at: p.from,
              sookshma_end_at: p.until,
            })),
            { onConflict: "birth_detail_id,sookshma_start_at", ignoreDuplicates: true },
          )
          .abortSignal(timeout()),
      );
      cursor = pratyantar.until;
    }
    done = true;
    return cursor < through;
  } finally {
    await callPhase2Function("finish_cosmic_generation", {
      p_key: workKey,
      p_lease: lease,
      p_done: done,
    }).catch(() => undefined);
    await logApiUsage({
      userId,
      sessionId,
      provider,
      operation: "aura_sookshma_dashas",
      model: "vimshottari",
      status: done ? "success" : "failure",
      durationMs: Date.now() - started,
      errorCode: done ? null : "aura_dasha_cache_failed",
    }).catch(() => undefined);
  }
}
