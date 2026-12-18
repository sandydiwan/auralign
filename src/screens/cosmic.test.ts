import { beforeEach, expect, it, vi } from "vitest";
import { getCosmic } from "../cosmic.functions";
import { prepareAuraDashas } from "../aura-dashas.functions";
import cosmic from "./cosmic.html?raw";
import { MOUNTS } from "./mounts";

vi.mock("../cosmic.functions", () => ({ getCosmic: vi.fn() }));
vi.mock("../aura-dashas.functions", () => ({ prepareAuraDashas: vi.fn() }));
const request = vi.mocked(getCosmic);

beforeEach(() => request.mockReset());

function mount() {
  const root = document.createElement("section");
  root.innerHTML = cosmic;
  const cleanup = MOUNTS["cosmic"]!(root, vi.fn());
  return { root, cleanup };
}

it("keeps the chart hidden until the report is ready, including after a retry", async () => {
  const strengths = Array.from({ length: 3 }, () => ({
    title: "Focus",
    description: "Steady effort.",
  }));
  const report = {
    status: "report",
    birthDetailId: "88a792cb-f3db-4066-abf3-050eb3e2d456",
    report: {
      planetary_interpretations: { moon: "Your Moon interpretation." },
      plain_language: {
        personality_phrase: "A curious mind",
        personality_summary: "You enjoy learning & exploring.",
      },
      personality_report: {
        core_personality: "Your personality report.",
        emotional_world: "Emotional world",
        mind_and_communication: "Communication",
        natural_strengths: strengths,
        growth_opportunities: strengths,
        love_and_relationships: "Relationships",
        career_and_ambition: "Career",
        life_direction: "Life direction",
        closing_reflection: "Closing reflection",
      },
    },
  } as const;
  let resolveFirstReport!: (result: Awaited<ReturnType<typeof getCosmic>>) => void;
  const firstReport = new Promise<Awaited<ReturnType<typeof getCosmic>>>((resolve) => {
    resolveFirstReport = resolve;
  });
  request
    .mockResolvedValueOnce({
      status: "chart",
      birth: { date: "2000-01-01", time: "13:45:00", city: "Singapore", country: "Singapore" },
      placements: [
        {
          name: "Ascendant",
          current_sign: 1,
          house_number: 1,
          zodiac_sign_name: "Aries",
          isRetro: false,
        },
        {
          name: "Moon",
          current_sign: 3,
          house_number: 3,
          zodiac_sign_name: "Gemini",
          isRetro: false,
        },
      ],
    })
    .mockReturnValueOnce(firstReport)
    .mockResolvedValueOnce(report);
  const { root, cleanup } = mount();
  const content = root.querySelector<HTMLElement>("[data-cosmic-content]")!;
  const prepare = vi.mocked(prepareAuraDashas).mockImplementation(async () => {
    expect(content.hidden).toBe(false);
    return new Promise<boolean | undefined>(() => {});
  });
  const status = root.querySelector("[data-cosmic-status]")!;
  const retry = root.querySelector<HTMLButtonElement>("[data-cosmic-report-retry]")!;
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(status.textContent).toContain("Please wait");
  expect(content.hidden).toBe(true);
  expect(prepare).not.toHaveBeenCalled();
  expect(root.querySelector("[data-cosmic-birth]")?.textContent).toBe("");

  resolveFirstReport({ status: "error" });
  await vi.waitFor(() => expect(retry.hidden).toBe(false));
  expect(content.hidden).toBe(true);
  retry.click();
  await vi.waitFor(() => expect(content.hidden).toBe(false));
  await vi.waitFor(() =>
    expect(root.querySelector("[data-cosmic-birth]")?.textContent).toContain("Singapore"),
  );
  expect(root.querySelector("[data-cosmic-chart]")?.getAttribute("aria-label")).toContain("Aries");
  expect(root.querySelector("[data-cosmic-placements]")?.textContent).toContain("Gemini");
  expect(request.mock.calls.map(([options]) => options?.data)).toEqual(["D1", "report", "report"]);
  expect(content.textContent).toContain("Your personality report.");
  await vi.waitFor(() =>
    expect(prepare).toHaveBeenCalledExactlyOnceWith({ data: report.birthDetailId }),
  );
  expect(status.textContent).toBe("");

  const share = root.querySelector<HTMLButtonElement>('[aria-label="Share PDF on WhatsApp"]')!;
  const sharePdf = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue(undefined);
  const canShare = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
  vi.stubGlobal("navigator", { share: sharePdf, canShare });
  try {
    share.click();
    expect(sharePdf).toHaveBeenCalledTimes(1);
    const file = sharePdf.mock.calls[0]?.[0].files?.[0];
    expect(file?.name).toBe("Auralign-Cosmic-Analysis.pdf");
    expect(file?.type).toBe("application/pdf");
    const signature = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(file!.slice(0, 5));
    });
    expect(signature).toBe("%PDF-");
    share.click();
    expect(root.querySelector("[data-cosmic-share-status]")?.textContent).toContain(
      "does not support direct PDF sharing",
    );
    expect(sharePdf).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
  cleanup?.();
});

it("offers a birth-details link and keeps the chart hidden when the time is unknown", async () => {
  request.mockResolvedValue({ status: "unknown_time" });
  const { root, cleanup } = mount();
  await vi.waitFor(() =>
    expect(root.querySelector("[data-cosmic-edit]")?.hasAttribute("hidden")).toBe(false),
  );
  expect(root.querySelector("[data-cosmic-content]")?.hasAttribute("hidden")).toBe(true);
  expect(request).toHaveBeenCalledTimes(1);
  cleanup?.();
});
