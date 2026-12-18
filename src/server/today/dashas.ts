import { z } from "zod";
import { buildPlanetsRequest } from "../astrology/planets.server";

export const dashaEndpoint = "/vimsottari/dasa-information";
export const dashaLevels = [
  "maha_dasa",
  "antar_dasa",
  "pratyantar_dasa",
  "sookshma_antar_dasa",
  "praana_antar_dasa",
] as const;

const period = z.object({
  Lord: z.enum(["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn", "Rahu", "Ketu"]),
  start_time: z.string(),
  end_time: z.string(),
});
const response = z.object({ statusCode: z.literal(200), output: z.string() });

export function dashaRequest(
  birth: Parameters<typeof buildPlanetsRequest>[0],
  settings: Parameters<typeof buildPlanetsRequest>[1],
  instant: Date,
) {
  const { settings: calculation, ...details } = buildPlanetsRequest(birth, settings);
  const { observation_point, ayanamsha } = calculation;
  // The endpoint has one offset field and no event timezone. Use the request's birth offset
  // for the event clock as well, independently of the user's current display timezone.
  const event = new Date(
    Math.floor(instant.getTime() / 1000) * 1000 + details.timezone * 3_600_000,
  );
  return {
    ...details,
    config: { observation_point, ayanamsha },
    event_data: {
      year: event.getUTCFullYear(),
      month: event.getUTCMonth() + 1,
      date: event.getUTCDate(),
      hours: event.getUTCHours(),
      minutes: event.getUTCMinutes(),
      seconds: event.getUTCSeconds(),
    },
  };
}

function periodTime(value: string, offsetHours: number) {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?$/.exec(value);
  if (!match) throw new Error("Invalid Dasha timestamp.");
  const [, day, time, fraction = ""] = match;
  const wall = Date.parse(`${day}T${time}Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 19) !== `${day}T${time}`) {
    throw new Error("Invalid Dasha timestamp.");
  }
  return wall + Number(fraction.padEnd(6, "0")) / 1000 - offsetHours * 3_600_000;
}

export function normalizeDashas(raw: unknown, reference: Date, birthOffsetHours: number) {
  const decoded: unknown = JSON.parse(response.parse(raw).output);
  const parsed = z.record(z.string(), z.unknown()).parse(decoded);
  const periods = dashaLevels.map((level) => {
    const data = period.parse(parsed[level]);
    const start = periodTime(data.start_time, birthOffsetHours);
    const end = periodTime(data.end_time, birthOffsetHours);
    const instant = reference.getTime();
    if (!(start <= instant && instant < end))
      throw new Error("Dasha is outside its validity period.");
    return { level, lord: data.Lord, start, end };
  });
  const start = Math.max(...periods.map((entry) => entry.start));
  const end = Math.min(...periods.map((entry) => entry.end));
  return {
    dasha: Object.fromEntries(periods.map(({ level, lord }) => [level, lord])),
    dasha_valid_until: Object.fromEntries(
      periods.slice(-2).map(({ level, end }) => [level, new Date(end).toISOString()]),
    ),
    validFrom: new Date(Math.ceil(start)).toISOString(),
    validUntil: new Date(Math.ceil(end)).toISOString(),
  };
}
