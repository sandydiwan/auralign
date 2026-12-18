import { describe, expect, it } from "vitest";
import { validateBirthDateTime } from "./birth-details";

describe("validated birth date/time", () => {
  it("uses noon and computes the historical local offset when time is unknown", () => {
    expect(
      validateBirthDateTime({
        date: "1990-01-15",
        time: null,
        timeKnown: false,
        timezone: "Asia/Singapore",
      }),
    ).toEqual({
      date: "1990-01-15",
      time: "12:00:00",
      timeKnown: false,
      timezone: "Asia/Singapore",
      utcOffsetMinutes: 480,
    });
  });

  it("rejects invalid time zones and impossible local times", () => {
    expect(() =>
      validateBirthDateTime({
        date: "1990-01-15",
        time: "12:00",
        timeKnown: true,
        timezone: "Mars/Olympus",
      }),
    ).toThrow();
    expect(() =>
      validateBirthDateTime({
        date: "2024-03-10",
        time: "02:30",
        timeKnown: true,
        timezone: "America/New_York",
      }),
    ).toThrow(/does not exist/);
  });

  it("requires explicit choice for an ambiguous fall-back time", () => {
    const base = {
      date: "2024-11-03",
      time: "01:30",
      timeKnown: true,
      timezone: "America/New_York",
    };
    expect(() => validateBirthDateTime(base)).toThrow(/occurs twice/);
    expect(validateBirthDateTime({ ...base, disambiguation: "earlier" }).utcOffsetMinutes).toBe(
      -240,
    );
    expect(validateBirthDateTime({ ...base, disambiguation: "later" }).utcOffsetMinutes).toBe(-300);
  });
});
