import { afterEach, expect, it, vi } from "vitest";
import { cacheAuraDashas } from "./aura-dashas.server";

const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mock.from },
}));
vi.mock("../phase2/database.server", () => ({ callPhase2Function: mock.rpc }));
vi.mock("../phase2/logging.server", () => ({ logApiUsage: vi.fn().mockResolvedValue(null) }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("fetches the active parent hierarchy and stores the complete timeline for the requested birth record", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T00:00:00Z"));
  vi.stubEnv("ACCESS_TOKEN", "test-token");
  const birth = {
    id: "updated-birth",
    birth_date: "1990-01-01",
    birth_time: "12:00:00",
    birth_time_known: true,
    latitude: 1.3,
    longitude: 103.8,
    utc_offset_minutes: 480,
  };
  const query = (data: unknown) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  });
  const birthQuery = query(birth);
  const upsert = vi.fn().mockReturnValue({
    abortSignal: vi.fn().mockResolvedValue({ data: null, error: null }),
  });
  mock.from.mockImplementation((table: string) => {
    if (table === "birth_details") return birthQuery;
    if (table === "cosmic_reports") return query({ id: "report" });
    return {
      ...query(null),
      abortSignal: vi.fn().mockResolvedValue({ data: [], error: null }),
      upsert,
    };
  });
  mock.rpc.mockResolvedValue("lease");
  const names = ["Mercury", "Ketu", "Venus", "Sun", "Moon", "Mars", "Rahu", "Jupiter", "Saturn"];
  const makeSookshma = (day: number) =>
    names.map((planet, i) => ({
      planet,
      start: `${i + day}-12-2026  0:0`,
      end: `${i + day + 1}-12-2026  0:0`,
    }));
  const sookshma = makeSookshma(1);
  const group = (...entries: [string, string, string][]) =>
    entries.map(([planet, start, end]) => ({ planet, start, end }));
  const current = group(["Mercury", "1-12-2026  0:0", "10-12-2026  0:0"])[0]!;
  const future = group(
    ["Ketu", "10-12-2026  0:0", "19-12-2026  0:0"],
    ["Venus", "19-12-2026  0:0", "28-12-2026  0:0"],
  );
  const pad = <T>(entries: T[]) => [
    ...entries,
    ...Array.from({ length: 9 - entries.length }, () => entries.at(-1)!),
  ];
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        major: {
          dasha_period: pad(
            group(
              ["Mercury", "1-1-2020  0:0", "10-12-2026  0:0"],
              ["Ketu", "10-12-2026  0:0", "1-1-2037  0:0"],
            ),
          ),
        },
        minor: { dasha_period: pad(group(["Saturn", "1-1-2026  0:0", "10-12-2026  0:0"])) },
        sub_minor: { dasha_period: pad([current]) },
      }),
    )
    .mockResolvedValueOnce(Response.json(sookshma))
    .mockResolvedValueOnce(Response.json(pad(group(["Ketu", "10-12-2026  0:0", "1-1-2029  0:0"]))))
    .mockResolvedValueOnce(Response.json(pad(future)))
    .mockResolvedValueOnce(Response.json(makeSookshma(10)))
    .mockResolvedValueOnce(Response.json(makeSookshma(19)));
  vi.stubGlobal("fetch", fetchMock);

  await expect(cacheAuraDashas("owner", "session", birth.id)).resolves.toBe(true);

  expect(birthQuery.eq.mock.calls).toEqual([
    ["id", birth.id],
    ["user_id", "owner"],
    ["is_current", true],
  ]);
  expect(fetchMock.mock.calls[1]?.[0]).toBe(
    "https://json.astrologyapi.com/v1/sub_sub_sub_vdasha/mercury/saturn/mercury",
  );
  expect(JSON.parse(fetchMock.mock.calls[1]?.[1].body)).toMatchObject({ year: 1990, tzone: 8 });
  const [rows, options] = upsert.mock.calls[0]!;
  expect(rows).toHaveLength(9);
  expect(
    rows.every(({ birth_detail_id }: { birth_detail_id: string }) => birth_detail_id === birth.id),
  ).toBe(true);
  expect(rows[0]).toMatchObject({
    maha_dasa: "Mercury",
    antar_dasa: "Saturn",
    pratyantar_dasa: "Mercury",
    sookshma_antar_dasa: "Mercury",
    sookshma_start_at: "2026-11-30T16:00:00.000Z",
  });
  expect(options).toEqual({
    onConflict: "birth_detail_id,sookshma_start_at",
    ignoreDuplicates: true,
  });
  expect(upsert).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/v1/current_vdasha_all",
    "/v1/sub_sub_sub_vdasha/mercury/saturn/mercury",
    "/v1/sub_vdasha/ketu",
    "/v1/sub_sub_vdasha/ketu/ketu",
    "/v1/sub_sub_sub_vdasha/ketu/ketu/ketu",
    "/v1/sub_sub_sub_vdasha/ketu/ketu/venus",
  ]);
  expect(upsert.mock.calls[2]?.[0][0]).toMatchObject({
    birth_detail_id: birth.id,
    maha_dasa: "Ketu",
    pratyantar_dasa: "Venus",
  });
  expect(mock.rpc).toHaveBeenLastCalledWith(
    "finish_cosmic_generation",
    expect.objectContaining({ p_done: true }),
  );
});
