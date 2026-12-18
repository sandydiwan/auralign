import { afterEach, expect, it, vi } from "vitest";
import { loadMoonTransit } from "./moon-transit.server";

const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mock.from },
}));
vi.mock("../phase2/database.server", () => ({ callPhase2Function: mock.rpc }));

afterEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("reuses the UTC day's snapshot until it reaches 12 hours old", async () => {
  vi.useFakeTimers();
  vi.stubEnv("FREEASTRO_API_KEY", "test-key");
  const fetchMoon = vi.fn().mockImplementation(async () =>
    Response.json({
      metadata: { ayanamsha: "lahiri" },
      planets: [
        { name: "Sun", sign: "Sagittarius" },
        { name: "Moon", sign: "Aquarius" },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchMoon);
  mock.rpc.mockResolvedValue("lease");

  const original = {
    date: "2026-12-14",
    moon_zodiac: "Capricorn",
    timestamp: "2026-12-14T01:00:00.000Z",
    zodiac_system: "sidereal_lahiri",
  };
  let stored = original;
  let cutoff = "";
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gt: vi.fn().mockImplementation((_column: string, value: string) => {
      cutoff = value;
      return query;
    }),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockImplementation(async () => ({
      data: stored.timestamp > cutoff ? stored : null,
      error: null,
    })),
    insert: vi.fn().mockImplementation((row: typeof original) => {
      stored = row;
      return { abortSignal: async () => ({ error: null }) };
    }),
  };
  mock.from.mockReturnValue(query);

  vi.setSystemTime(new Date("2026-12-14T12:59:59.999Z"));
  await expect(loadMoonTransit()).resolves.toEqual(original);
  expect(fetchMoon).not.toHaveBeenCalled();

  vi.setSystemTime(new Date("2026-12-14T13:00:00.000Z"));
  const updated = {
    ...original,
    moon_zodiac: "Aquarius",
    timestamp: "2026-12-14T13:00:00.000Z",
  };
  await expect(loadMoonTransit()).resolves.toEqual(updated);
  await expect(loadMoonTransit()).resolves.toEqual(updated);
  expect(query.eq).toHaveBeenCalledWith("date", original.date);
  expect(query.eq).toHaveBeenCalledWith("zodiac_system", "sidereal_lahiri");
  expect(query.insert).toHaveBeenCalledExactlyOnceWith(updated);
  expect(fetchMoon).toHaveBeenCalledTimes(1);
});
