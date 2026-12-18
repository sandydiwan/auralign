import { expect, it } from "vitest";
import { dashaLevels, dashaRequest, normalizeDashas } from "./dashas";

it("uses the birth offset for the provider event independently of the display timezone", () => {
  const payload = dashaRequest(
    {
      birth_date: "1990-01-02",
      birth_time: "12:00:00",
      birth_time_known: true,
      latitude: 1.3,
      longitude: 103.8,
      utc_offset_minutes: 330,
    },
    { ayanamsha: "lahiri", observation_point: "topocentric", language: "en" },
    new Date("2026-11-27T20:00:00.125Z"),
  );
  expect(payload.timezone).toBe(5.5);
  expect(payload.event_data).toEqual({
    year: 2026,
    month: 11,
    date: 28,
    hours: 1,
    minutes: 30,
    seconds: 0,
  });
  expect(payload.config).toEqual({ ayanamsha: "lahiri", observation_point: "topocentric" });
});

it("validates cached period boundaries and excludes Deha and all finer levels", () => {
  const raw = {
    statusCode: 200,
    output: JSON.stringify({
      ...Object.fromEntries(
        dashaLevels.map((level) => [
          level,
          {
            Lord: level === "praana_antar_dasa" ? "Mars" : "Jupiter",
            start_time: "2026-11-27 08:00:00.100000",
            end_time: "2026-11-27 09:00:00.100000",
          },
        ]),
      ),
      deha_antar_dasa: { Lord: "Venus" },
    }),
  };
  const result = normalizeDashas(raw, new Date("2026-11-27T00:30:00Z"), 8);
  expect(Object.keys(result.dasha)).toEqual(dashaLevels);
  expect(result.dasha["praana_antar_dasa"]).toBe("Mars");
  expect(result.validFrom).toBe("2026-11-27T00:00:00.100Z");
  expect(result.validUntil).toBe("2026-11-27T01:00:00.100Z");
  expect(() => normalizeDashas(raw, new Date(result.validUntil), 8)).toThrow("validity");
});
