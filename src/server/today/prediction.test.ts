import { describe, expect, it } from "vitest";
import { currentAstrologyTime, dailyPrediction } from "./prediction";

describe("current astrology time", () => {
  it.each(["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn"])(
    "derives %s from the server timestamp and browser timezone",
    (lord) => {
      const day = ["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn"].indexOf(lord);
      const instant = new Date(Date.UTC(2026, 10, 21 + day, 17));
      expect(currentAstrologyTime(instant, "Asia/Singapore")).toMatchObject({
        time: "01:00:00",
        utc_offset: 8,
        day_lord: lord,
      });
    },
  );

  it("distinguishes repeated DST times and handles fractional offsets", () => {
    expect(
      currentAstrologyTime(new Date("2026-11-01T05:30:00Z"), "America/New_York"),
    ).toMatchObject({
      date: "2026-11-01",
      time: "01:30:00",
      utc_offset: -4,
    });
    expect(
      currentAstrologyTime(new Date("2026-11-01T06:30:00Z"), "America/New_York"),
    ).toMatchObject({
      date: "2026-11-01",
      time: "01:30:00",
      utc_offset: -5,
    });
    expect(
      currentAstrologyTime(new Date("2026-11-01T06:30:00Z"), "Asia/Kathmandu").utc_offset,
    ).toBe(5.75);
    expect(() => currentAstrologyTime(new Date(), "+05:00")).toThrow();
  });
});

const card = {
  life_area: "career",
  action: "Finish an open task.",
  why_today: "This placement supports steady work.",
  reading_headline: "Make room to focus",
  deeper_reading: ["Start with the smallest task.", "Make a short list."],
};

describe("daily prediction validation", () => {
  it.each([2, 3])("accepts %i distinct priorities", (count) => {
    const priorities = [
      card,
      { ...card, life_area: "education" },
      { ...card, life_area: "relationships" },
    ].slice(0, count);
    expect(
      dailyPrediction.safeParse({ daily_overview: "Plan your day.", priorities }).success,
    ).toBe(true);
  });
  it("rejects duplicates, blank paragraphs and unexpected fields", () => {
    const second = { ...card, life_area: "finance" };
    for (const priorities of [
      [card, card],
      [card, { ...second, deeper_reading: [" ", "Second paragraph."] }],
      [card, { ...second, extra: true }],
      [card, { ...second, life_area: "travel" }],
    ]) {
      expect(
        dailyPrediction.safeParse({ daily_overview: "Plan your day.", priorities }).success,
      ).toBe(false);
    }
  });
});
