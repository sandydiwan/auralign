import type { Database } from "../../integrations/supabase/types";
import { getAstrologyProviderConfig } from "./provider-config.server";

type Birth = Pick<
  Database["public"]["Tables"]["birth_details"]["Row"],
  "birth_date" | "birth_time" | "birth_time_known" | "latitude" | "longitude" | "utc_offset_minutes"
>;

export type CalculationSettings = {
  observation_point: "topocentric" | "geocentric";
  ayanamsha: "lahiri" | "sayana" | "tropical";
  language: "en";
};

export const required = [
  "Ascendant",
  "Sun",
  "Moon",
  "Mars",
  "Mercury",
  "Jupiter",
  "Venus",
  "Saturn",
  "Rahu",
  "Ketu",
] as const;
const outer = ["Uranus", "Neptune", "Pluto"] as const;
const signs = [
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
];

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

export function buildPlanetsRequest(birth: Birth, settings: CalculationSettings) {
  if (!birth.birth_time_known)
    throw new Error("A known birth time is required for this natal chart.");
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth.birth_date);
  const timeParts = /^(\d{2}):(\d{2}):(\d{2})$/.exec(birth.birth_time);
  if (!dateParts || !timeParts) throw new Error("Invalid saved birth details.");
  const [, year, month, date] = dateParts.map(Number);
  const [, hours, minutes, seconds] = timeParts.map(Number);
  const calendar = new Date(Date.UTC(year!, month! - 1, date));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() + 1 !== month ||
    calendar.getUTCDate() !== date ||
    hours! > 23 ||
    minutes! > 59 ||
    seconds! > 59 ||
    !inRange(birth.latitude, -90, 90) ||
    !inRange(birth.longitude, -180, 180) ||
    !inRange(birth.utc_offset_minutes, -14 * 60, 14 * 60) ||
    !Number.isInteger(birth.utc_offset_minutes)
  )
    throw new Error("Invalid saved birth details.");

  return {
    year,
    month,
    date,
    hours,
    minutes,
    seconds,
    latitude: birth.latitude,
    longitude: birth.longitude,
    timezone: birth.utc_offset_minutes / 60,
    settings,
  };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid astrology provider response.");
  }
  return value as Record<string, unknown>;
}

const numericFields = {
  degrees: [0, 29],
  minutes: [0, 59],
  nakshatra_number: [1, 27],
  nakshatra_pada: [1, 4],
} as const;
const textFields = ["zodiac_sign_lord", "nakshatra_name", "nakshatra_vimsottari_lord"] as const;

function normalizePlacement(value: unknown, ascendant: number) {
  const row = object(value);
  const { current_sign, house_number, fullDegree, normDegree, isRetro, zodiac_sign_name } = row;
  if (
    !inRange(current_sign, 1, 12) ||
    !Number.isInteger(current_sign) ||
    house_number !== ((current_sign - ascendant + 12) % 12) + 1 ||
    typeof zodiac_sign_name !== "string" ||
    zodiac_sign_name !== signs[current_sign - 1] ||
    !inRange(fullDegree, 0, 360) ||
    fullDegree === 360 ||
    !inRange(normDegree, 0, 30) ||
    normDegree === 30 ||
    Math.abs(fullDegree - ((current_sign - 1) * 30 + normDegree)) > 0.00001 ||
    (isRetro !== "true" && isRetro !== "false")
  )
    throw new Error("Invalid astrology placement.");

  const details: Partial<
    Record<keyof typeof numericFields | (typeof textFields)[number] | "seconds", string | number>
  > = {};
  for (const field of Object.keys(numericFields) as (keyof typeof numericFields)[]) {
    if (row[field] === undefined) continue;
    const [min, max] = numericFields[field];
    if (!inRange(row[field], min, max) || !Number.isInteger(row[field]))
      throw new Error("Invalid astrology placement.");
    details[field] = row[field];
  }
  for (const field of textFields) {
    const value = row[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim()) throw new Error("Invalid astrology placement.");
    details[field] = value;
  }
  if (row["seconds"] !== undefined) {
    if (!inRange(row["seconds"], 0, 60) || row["seconds"] === 60)
      throw new Error("Invalid astrology placement.");
    details.seconds = row["seconds"];
  }
  return {
    current_sign,
    house_number,
    fullDegree,
    normDegree,
    zodiac_sign_name,
    isRetro: isRetro === "true",
    ...details,
  };
}

export function normalizePlanetsResponse(raw: unknown) {
  const body = object(raw);
  if (body["statusCode"] === 429) throw new Error("Astrology provider quota unavailable.");
  if (body["statusCode"] !== 200) throw new Error("Astrology provider rejected the request.");
  const output = object(body["output"]);
  const ascendant = object(output["Ascendant"])["current_sign"];
  if (!inRange(ascendant, 1, 12) || !Number.isInteger(ascendant))
    throw new Error("Invalid Ascendant.");
  return [...required, ...outer].flatMap((name) =>
    (outer as readonly string[]).includes(name) && output[name] === undefined
      ? []
      : [{ name, ...normalizePlacement(output[name], ascendant) }],
  );
}

export async function fetchPlanets(birth: Birth, settings: CalculationSettings) {
  return fetchAstrologyChart("D1", birth, settings);
}

export const chartEndpoints = {
  D1: "/planets/extended",
  D9: "/navamsa-chart-info",
  D10: "/d10-chart-info",
  D7: "/d7-chart-info",
} as const;
export type ChartType = keyof typeof chartEndpoints;

export function normalizeDivisionalResponse(raw: unknown) {
  const body = object(raw);
  if (body["statusCode"] === 429) throw new Error("Astrology provider quota unavailable.");
  if (body["statusCode"] !== 200) throw new Error("Astrology provider rejected the request.");
  const entries = new Map<string, Record<string, unknown>>();
  for (const value of Object.values(object(body["output"]))) {
    const row = object(value);
    const name = row["name"];
    if (typeof name !== "string" || entries.has(name)) throw new Error("Invalid divisional placement.");
    entries.set(name, row);
  }
  const ascendant = entries.get("Ascendant")?.["current_sign"];
  if (!inRange(ascendant, 1, 12) || !Number.isInteger(ascendant)) throw new Error("Invalid Ascendant.");
  return [...required, ...outer.filter((name) => entries.has(name))].map((name) => {
    const row = entries.get(name);
    const sign = row?.["current_sign"];
    const house = row?.["house_number"];
    const retrograde = row?.["isRetro"];
    if (!inRange(sign, 1, 12) || !Number.isInteger(sign) ||
        house !== ((sign - ascendant + 12) % 12) + 1 ||
        (retrograde !== "true" && retrograde !== "false")) throw new Error("Invalid divisional placement.");
    return {name, current_sign: sign, house_number: house, zodiac_sign_name: signs[sign - 1]!, isRetro: retrograde === "true"};
  });
}

export async function fetchAstrologyChart(type: ChartType, birth: Birth, settings: CalculationSettings) {
  const { settings: config, ...birthPayload } = buildPlanetsRequest(birth, settings);
  const { key, base } = getAstrologyProviderConfig();

  const response = await fetch(`${base}${chartEndpoints[type]}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body: JSON.stringify({ ...birthPayload, ...(type === "D1" ? { settings: config } : { config }) }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 429) throw new Error("Astrology provider quota unavailable.");
  if (!response.ok) throw new Error("Astrology provider request failed.");
  const raw = (await response.json()) as import("../../integrations/supabase/types").Json;
  return { raw, placements: type === "D1" ? normalizePlanetsResponse(raw) : normalizeDivisionalResponse(raw) };
}
