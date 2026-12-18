import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPlanetsRequest, fetchPlanets, normalizePlanetsResponse } from "./planets.server";

const birth = {
  birth_date: "1990-06-15",
  birth_time: "10:30:00",
  birth_time_known: true,
  latitude: 1.3521,
  longitude: 103.8198,
  utc_offset_minutes: 480,
};
const settings = { observation_point: "topocentric", ayanamsha: "lahiri", language: "en" } as const;
const names = [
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
  "Uranus",
];
const placement = {
  current_sign: 5,
  house_number: 1,
  fullDegree: 125,
  normDegree: 5,
  zodiac_sign_name: "Leo",
  isRetro: "false",
  degrees: 5,
};
const fixture = () => ({
  statusCode: 200,
  output: Object.fromEntries(
    names.map((name) => [
      name,
      {
        ...placement,
        isRetro: name === "Rahu" ? "true" : "false",
      },
    ]),
  ),
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Planets Extended", () => {
  it.each([
    [480, 8],
    [-210, -3.5],
    [345, 5.75],
  ])("uses stored offset %i minutes", (offset, hours) => {
    expect(buildPlanetsRequest({ ...birth, utc_offset_minutes: offset }, settings)).toEqual({
      year: 1990,
      month: 6,
      date: 15,
      hours: 10,
      minutes: 30,
      seconds: 0,
      latitude: 1.3521,
      longitude: 103.8198,
      timezone: hours,
      settings,
    });
  });

  it("rejects unknown birth time and invalid dates", () => {
    expect(() => buildPlanetsRequest({ ...birth, birth_time_known: false }, settings)).toThrow(
      /known birth time/,
    );
    expect(() => buildPlanetsRequest({ ...birth, birth_date: "1990-02-30" }, settings)).toThrow(
      /Invalid saved/,
    );
  });

  it("preserves occupied houses, additional planets and explicit retrogrades", () => {
    const raw = fixture();
    raw.output["Sun"] = {
      ...placement,
      current_sign: 2,
      house_number: 10,
      fullDegree: 35,
      zodiac_sign_name: "Taurus",
    };
    const placements = normalizePlanetsResponse(raw);
    expect(placements.map(({ name }) => name)).toEqual(names);
    expect(placements.find(({ name }) => name === "Sun")).toMatchObject({
      current_sign: 2,
      house_number: 10,
      isRetro: false,
    });
    expect(placements.find(({ name }) => name === "Rahu")?.isRetro).toBe(true);
  });

  it.each([
    { house_number: 3 },
    { current_sign: 0 },
    { zodiac_sign_name: "Aries" },
    { isRetro: "FALSE" },
    { normDegree: 30 },
    { nakshatra_pada: 5 },
  ])("rejects malformed placement %o", (change) => {
    const raw = fixture();
    raw.output["Moon"] = { ...placement, ...change };
    expect(() => normalizePlanetsResponse(raw)).toThrow(/placement/);
  });

  it("rejects a missing graha or provider quota error", () => {
    const raw = fixture();
    delete raw.output["Moon"];
    expect(() => normalizePlanetsResponse(raw)).toThrow(/response/);
    expect(() => normalizePlanetsResponse({ statusCode: 429 })).toThrow(/quota/);
  });

  it("makes one authenticated request and retains the successful raw response", async () => {
    vi.stubEnv("ASTROLOGY_API_KEY", "test-key");
    vi.stubEnv("ASTROLOGY_API_BASE_URL", "https://json.freeastrologyapi.com");
    const raw = fixture();
    const fetchMock = vi.fn().mockResolvedValue(Response.json(raw));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchPlanets(birth, settings)).raw).toEqual(raw);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "https://json.freeastrologyapi.com/planets/extended",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": "test-key" },
      }),
    );
    fetchMock.mockResolvedValue(Response.json({}, { status: 429 }));
    await expect(fetchPlanets(birth, settings)).rejects.toThrow(/quota/);
    fetchMock.mockResolvedValue(Response.json({}, { status: 500 }));
    await expect(fetchPlanets(birth, settings)).rejects.toThrow(/request failed/);
  });
});
