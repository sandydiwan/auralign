import { describe, expect, it, vi } from "vitest";
import { newestFirst, sampleConversations } from "@/screens/history-data";
import historyShell from "@/screens/history.html?raw";
import { renderSampleHistory, wireHistory } from "@/screens/history";
import { getAuraHistory } from "@/aura.functions";

vi.mock("@/aura.functions", () => ({ getAuraHistory: vi.fn() }));

it("renders saved conversations newest first and shows the current package", async () => {
  vi.mocked(getAuraHistory).mockResolvedValue({
    packageName: "Aura Plus",
    conversations: [
      { id: "first", date: "2026-12-01T00:00:00Z", subject: "Earlier question", messages: [] },
      {
        id: "second",
        date: "2026-12-02T00:00:00Z",
        subject: "Latest question",
        messages: [{ role: "AURA", text: "<em>Answer</em>" }],
      },
    ],
  });
  const root = document.createElement("section");
  root.innerHTML = historyShell;
  const cleanup = wireHistory(root);
  await vi.waitFor(() =>
    expect(root.querySelector("[data-history-package]")?.textContent).toBe("Aura Plus"),
  );
  const first = root.querySelector("details")!;
  expect(first.querySelector("summary")?.textContent).toBe("Latest question");
  first.querySelector("summary")?.click();
  expect(first.open).toBe(true);
  expect(first.querySelector(".history-transcript")?.textContent).toContain("<em>Answer</em>");
  expect(first.querySelector("em")).toBeNull();
  cleanup();
});

it("shows the current package when conversations cannot be loaded", async () => {
  vi.mocked(getAuraHistory).mockResolvedValue({ packageName: "Aura Plus", conversations: null });
  const root = document.createElement("section");
  root.innerHTML = historyShell;
  const cleanup = wireHistory(root);
  await vi.waitFor(() =>
    expect(root.querySelector("[data-history-status]")?.textContent).toContain(
      "Aura History could not be loaded",
    ),
  );
  expect(root.querySelector("[data-history-package]")?.textContent).toBe("Aura Plus");
  cleanup();
});

describe("Conversation history", () => {
  it("orders conversation dates descending without mutating the source", () => {
    expect(newestFirst(sampleConversations).map((item) => item.date)).toEqual([
      "2026-11-02T09:20:00+08:00",
      "2026-11-01T15:45:00+08:00",
      "2026-10-30T18:10:00+08:00",
      "2026-10-28T08:30:00+08:00",
    ]);
    expect(sampleConversations[0]?.id).toBe("relationships");
  });
});

describe("Aura History header", () => {
  const html = renderSampleHistory(historyShell);

  it("names the page Aura History, not Aura Chat History", () => {
    expect(html).toContain('<h1 class="sr-only">Aura History</h1>');
    expect(html).not.toContain("Aura Chat History");
  });

  it("shows the gold pill label and drops the AURALIGN eyebrow", () => {
    expect(html).toContain(
      'letter-spacing: 0.2em; text-transform: uppercase; color: #D7B84A">Aura History</div>',
    );
    expect(html).not.toContain("AURALIGN");
  });
});
