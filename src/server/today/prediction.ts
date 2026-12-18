import { z } from "zod";

const lords = ["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn"] as const;

export function currentAstrologyTime(timestamp: Date, timeZone: string) {
  if (timeZone.length > 100 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timeZone)) {
    throw new Error("Invalid IANA timezone.");
  }
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const values = Object.fromEntries(
    formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]),
  );
  const date = `${values["year"]}-${values["month"]}-${values["day"]}`;
  const time = `${values["hour"]}:${values["minute"]}:${values["second"]}`;
  const wallClock = Date.parse(`${date}T${time}Z`);
  return {
    date,
    time,
    timezone: formatter.resolvedOptions().timeZone,
    utc_offset: (wallClock - Math.floor(timestamp.getTime() / 1000) * 1000) / 3_600_000,
    day_lord: lords[new Date(wallClock).getUTCDay()]!,
  };
}

export const lifeAreas = [
  "health",
  "relationships",
  "finance",
  "career",
  "spirituality",
  "education",
] as const;

const text = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine((value) =>
      Array.from(value).every((character) => character >= " " || "\t\n\r".includes(character)),
    );

const priority = z
  .object({
    life_area: z.enum(lifeAreas),
    action: text(500),
    why_today: text(1000),
    reading_headline: text(250),
    deeper_reading: z.tuple([text(2500), text(2500)]),
  })
  .strict();

export const dailyPrediction = z
  .object({
    daily_overview: text(1600),
    priorities: z
      .array(priority)
      .min(2)
      .max(3)
      .refine(
        (priorities) =>
          new Set(priorities.map(({ life_area }) => life_area)).size === priorities.length,
        "Life areas must be unique.",
      ),
  })
  .strict();

export type DailyPrediction = z.infer<typeof dailyPrediction>;
