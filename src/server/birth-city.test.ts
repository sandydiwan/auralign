import { afterEach, expect, it, vi } from "vitest";

vi.mock("./astrology/quota.server", () => ({ reserveAstrologyQuota: async () => true }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("uses the configured astrology key and base URL", async () => {
  vi.stubEnv("ASTROLOGY_API_KEY", "configured-key");
  vi.stubEnv("ASTROLOGY_API_BASE_URL", "https://json.freeastrologyapi.com/");
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json([
      {
        complete_name: "Pune, Maharashtra, India",
        location_name: "Pune",
        country: "India",
        latitude: 18.52,
        longitude: 73.86,
        timezone: "Asia/Kolkata",
      },
      { complete_name: "Incomplete result" },
    ]),
  );
  vi.stubGlobal("fetch", fetchMock);
  const { findBirthCities } = await import("./birth-city.server");

  await expect(findBirthCities("Pune")).resolves.toEqual([
    {
      label: "Pune, Maharashtra, India",
      city: "Pune",
      country: "India",
      latitude: 18.52,
      longitude: 73.86,
      timezone: "Asia/Kolkata",
    },
  ]);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    "https://json.freeastrologyapi.com/geo-details",
    expect.objectContaining({
      headers: { "Content-Type": "application/json", "x-api-key": "configured-key" },
      body: JSON.stringify({ location: "Pune" }),
    }),
  );
});

it("rejects an unexpected provider URL before sending credentials", async () => {
  vi.stubEnv("ASTROLOGY_API_KEY", "configured-key");
  vi.stubEnv("ASTROLOGY_API_BASE_URL", "https://example.invalid");
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { findBirthCities } = await import("./birth-city.server");

  await expect(findBirthCities("Pune")).rejects.toThrow("Astrology provider is not configured.");
  expect(fetchMock).not.toHaveBeenCalled();
});
