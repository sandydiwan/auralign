import { afterEach, expect, it, vi } from "vitest";
import today from "./today.html?raw";
import { getTodayPrediction } from "../today.functions";
import { wireToday } from "./today";
import type { DailyPrediction } from "../server/today/prediction";

vi.mock("../today.functions", () => ({ getTodayPrediction: vi.fn() }));
afterEach(() => vi.resetAllMocks());

const areas = ["career", "health", "education"] as const;

it.each([2, 3])(
  "renders %i generated priorities as text and expands them locally",
  async (size) => {
    const prediction: DailyPrediction = {
      daily_overview: "Today <img src=x onerror=alert(1)>",
      priorities: areas.slice(0, size).map((area) => ({
        life_area: area,
        action: "Take one concrete step.",
        why_today: "Apply consistent energy.",
        reading_headline: "Make progress",
        deeper_reading: ["First paragraph.", "Second paragraph."],
      })),
    };
    const request = vi.mocked(getTodayPrediction);
    request.mockResolvedValue({
      status: "completed",
      date: "2026-11-27",
      displayName: "Test",
      packageName: "Aura Plus",
      prediction,
    });
    const root = document.createElement("section");
    root.innerHTML = today;
    const clean = wireToday(root);
    await vi.waitFor(() => expect(root.querySelectorAll("details")).toHaveLength(size));
    expect(root.querySelector("[data-today-date]")?.textContent).toBe("Friday · 27 November");
    expect(root.querySelector("[data-today-badge]")?.textContent).toBe("Aura Plus");
    expect(root.querySelector("[data-today-title]")?.textContent).toContain(
      size === 2 ? "two" : "three",
    );
    expect(root.querySelector("[data-today-count]")?.textContent).toBe(`${size} of 6 life areas`);
    expect(root.querySelector("[data-today-overview]")?.textContent).toBe(
      prediction.daily_overview,
    );
    expect(root.querySelector("img")).toBeNull();
    const priorities = root.querySelectorAll("details");
    expect(root.querySelectorAll("details[open]")).toHaveLength(size);
    const next = priorities[1]!;
    next.querySelector("summary")?.click();
    expect(next.open).toBe(false);
    next.querySelector("summary")?.click();
    expect(next.open).toBe(true);
    expect(next.textContent).toContain("Second paragraph.");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0].data).toEqual({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      retry: false,
    });
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    const canShare = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    vi.stubGlobal("navigator", { share, canShare });
    try {
      const shareButton = root.querySelector<HTMLButtonElement>("[data-today-share-button]")!;
      shareButton.click();
      const data = share.mock.calls[0]?.[0];
      expect(data).toEqual({ files: [expect.any(File)] });
      expect(data?.files?.[0]?.name).toBe("Auralign-Daily-Prediction-2026-11-27.pdf");
      expect(data?.files?.[0]?.type).toBe("application/pdf");
      shareButton.click();
      expect(share).toHaveBeenCalledTimes(1);
      expect(root.querySelector("[data-today-share-status]")?.textContent).toContain(
        "Download PDF",
      );
    } finally {
      vi.unstubAllGlobals();
    }
    clean?.();
  },
);

it("shows a controlled retry without falling back to sample content", async () => {
  const request = vi.mocked(getTodayPrediction);
  request
    .mockResolvedValueOnce({ status: "astrology_failed" })
    .mockResolvedValueOnce({ status: "missing_chart" });
  const root = document.createElement("section");
  root.innerHTML = today;
  const clean = wireToday(root);
  const retry = root.querySelector<HTMLButtonElement>("[data-today-retry]")!;
  await vi.waitFor(() => expect(retry.hidden).toBe(false));
  expect(root.querySelectorAll("details")).toHaveLength(0);
  expect(root.textContent).not.toContain("Close one open task");
  retry.click();
  const link = root.querySelector<HTMLAnchorElement>("[data-today-action]")!;
  await vi.waitFor(() => expect(root.querySelector("[data-today-status]")?.textContent).toBe(""));
  expect(link.hidden).toBe(true);
  expect(request.mock.calls[1]?.[0].data.retry).toBe(true);
  clean?.();
});

it("shows only a message during generation and checks status without requesting a retry", async () => {
  vi.useFakeTimers();
  const root = document.createElement("section");
  root.innerHTML = today;
  const request = vi.mocked(getTodayPrediction).mockResolvedValue({ status: "pending" });
  const clean = wireToday(root);
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector("[data-today-status]")?.textContent).toContain("Please wait");
    expect(root.querySelector("[data-today-retry]")?.hasAttribute("hidden")).toBe(true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(request.mock.calls[1]?.[0].data).toMatchObject({ retry: false, statusOnly: true });
  } finally {
    clean?.();
    vi.useRealTimers();
  }
});
