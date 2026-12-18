import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadToday } from "./today.server";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(),
  db: vi.fn(),
  quota: vi.fn(),
  openai: vi.fn(),
  prompt: vi.fn(),
  dashas: vi.fn(),
  log: vi.fn(),
}));
vi.mock("../phase2/database.server", () => ({
  callPhase2Function: mock.rpc,
  phase2DatabaseConfig: () => ({ url: "http://127.0.0.1:54321" }),
}));
vi.mock("../../integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mock.db } }));
vi.mock("../astrology/quota.server", () => ({ reserveAstrologyQuota: mock.quota }));
vi.mock("../phase2/logging.server", () => ({ logApiUsage: mock.log }));
vi.mock("./moon-transit.server", () => ({
  loadMoonTransit: async () => ({
    date: "2026-11-27",
    moon_zodiac: "Gemini",
    timestamp: "2026-11-27T04:00:00.000Z",
  }),
}));
vi.mock("./providers.server", () => ({
  dailyOpenAiConfig: () => ({ key: "synthetic" }),
  prepareDailyPrompt: mock.prompt,
  fetchRunningDashas: mock.dashas,
  generateDailyPrediction: mock.openai,
}));

const priorities = (["career", "health"] as const).map((area) => ({
  life_area: area,
  action: "Make progress.",
  why_today: "A time for focus.",
  reading_headline: "Build momentum",
  deeper_reading: ["First paragraph.", "Second paragraph."],
}));
const prediction = { daily_overview: "Focus today.", priorities };
const metadata = { date: "2026-11-27", display_name: "Fixture", aura_pro: true };
const placements = [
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
].map((planet) => ({ planet, house: 1, sign: "Leo", retrograde: planet === "Moon" ? "Y" : "N" }));
const legacyPlacements = placements.map(({ planet, house, sign, retrograde }) => ({
  name: planet,
  house_number: house,
  zodiac_sign_name: sign,
  isRetro: retrograde === "Y",
}));
const birth = {
  id: "birth",
  birth_date: "1990-01-02",
  birth_time: "12:00:00",
  birth_time_known: true,
  latitude: 1.3,
  longitude: 103.8,
  utc_offset_minutes: 480,
};
const dasha = {
  statusCode: 200,
  output: JSON.stringify(
    Object.fromEntries(
      [
        "maha_dasa",
        "antar_dasa",
        "pratyantar_dasa",
        "sookshma_antar_dasa",
        "praana_antar_dasa",
        "deha_antar_dasa",
      ].map((name) => [
        name,
        { Lord: "Jupiter", start_time: "2026-11-27 11:00:00", end_time: "2026-11-27 13:00:00" },
      ]),
    ),
  ),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TODAY_LIVE_PROVIDERS", "approved-local-only");
  mock.prompt.mockReturnValue({ version: 1, model: "configured-luna-model" });
  mock.quota.mockResolvedValue(true);
  mock.log.mockResolvedValue("log-id");
});
afterEach(() => vi.unstubAllEnvs());

it("returns denial and completed cache hits without consuming provider quota", async () => {
  mock.rpc
    .mockResolvedValueOnce({ status: "ineligible" })
    .mockResolvedValueOnce({ status: "completed", prediction, ...metadata })
    .mockResolvedValueOnce([{ eligible: true, subscription_id: "active-subscription" }]);
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi
      .fn()
      .mockResolvedValue({ data: { plan_prices: { plans: { name: "Aura Plus" } } }, error: null }),
  };
  mock.db.mockReturnValue(query);
  await expect(loadToday("account", "session", "Asia/Singapore", false)).resolves.toEqual({
    status: "ineligible",
  });
  await expect(loadToday("account", "session", "Asia/Singapore", false)).resolves.toMatchObject({
    status: "completed",
    prediction,
    packageName: "Aura Plus",
  });
  expect(mock.db).toHaveBeenCalledExactlyOnceWith("subscriptions");
  expect(query.eq).toHaveBeenCalledWith("id", "active-subscription");
  expect(mock.quota).not.toHaveBeenCalled();
  expect(mock.openai).not.toHaveBeenCalled();
});

it.each([
  { format: "current", rows: placements },
  { format: "legacy", rows: legacyPlacements },
])("persists the validated output using $format stored placements", async ({ rows }) => {
  const queries: Record<string, unknown> = {
    astrology_charts: { placements_text: JSON.stringify(rows) },
    ai_prompt_templates: {},
    birth_details: birth,
    user_dashas: null,
  };
  mock.db.mockImplementation((name: string) => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      lte: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      abortSignal: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: queries[name], error: null }),
      upsert: vi
        .fn()
        .mockImplementation(() => ({ abortSignal: async () => ({ data: null, error: null }) })),
    };
    return chain;
  });
  let claimed = false;
  mock.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "advance_today_prediction") return true;
    if (name === "check_subscription_entitlement") return [];
    if (!args["p_claim"]) return { status: "ready", chart_id: "chart" };
    if (claimed) return { status: "pending" };
    claimed = true;
    return {
      status: "claimed",
      token: "winner",
      id: "record",
      chart_id: "chart",
      birth_id: "birth",
      reference: "2026-11-27T04:00:00Z",
      timezone: "Asia/Singapore",
      ...metadata,
    };
  });
  mock.dashas.mockResolvedValue(dasha);
  mock.openai.mockResolvedValue({ status: "completed", model: "actual-model", prediction });
  const results = await Promise.all(
    Array.from({ length: 2 }, () => loadToday("account", "session", "Asia/Singapore", false)),
  );
  expect(results.map(({ status }) => status).sort()).toEqual(["completed", "pending"]);
  expect(mock.quota).toHaveBeenCalledTimes(1);
  expect(mock.dashas).toHaveBeenCalledTimes(1);
  expect(mock.dashas).toHaveBeenCalledWith(
    expect.objectContaining({ config: { observation_point: "geocentric", ayanamsha: "lahiri" } }),
    expect.any(Function),
  );
  expect(mock.openai).toHaveBeenCalledTimes(1);
  const input = mock.openai.mock.calls[0]?.[1];
  expect(input.current.day_lord).toBe("Venus");
  expect(input.moon_transit).toEqual({
    sign: "Gemini",
    observed_at: "2026-11-27T04:00:00.000Z",
    zodiac_type: "sidereal",
    ayanamsha: "lahiri",
  });
  expect(input.natal).toEqual(placements);
  expect(input.dasha).not.toHaveProperty("deha_antar_dasa");
  expect(mock.rpc).toHaveBeenCalledWith(
    "advance_today_prediction",
    expect.objectContaining({ p_action: "openai", p_input: input }),
  );
  expect(mock.rpc).toHaveBeenCalledWith(
    "advance_today_prediction",
    expect.objectContaining({
      p_token: "winner",
      p_action: "complete",
      p_prediction: prediction,
      p_model: "actual-model",
    }),
  );
});
