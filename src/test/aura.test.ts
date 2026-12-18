import { expect, it, vi } from "vitest";
import html from "@/screens/aura.html?raw";
import { askAuraAnswer, askAuraClarification } from "@/aura.functions";
import { getAuraLinkContext, wireAura } from "@/screens/aura";

vi.mock("@/aura.functions", () => ({ askAuraClarification: vi.fn(), askAuraAnswer: vi.fn() }));
const conversationId = "88a792cb-f3db-4066-abf3-050eb3e2d456";

it("allows two follow-ups, preserves history, and counts only successful exchanges", async () => {
  const questions = ["What is your main goal?"];
  const clarify = vi
    .mocked(askAuraClarification)
    .mockReset()
    .mockResolvedValue({ status: "clarified", questions, conversationId });
  const request = vi
    .mocked(askAuraAnswer)
    .mockReset()
    .mockResolvedValueOnce({ status: "answered", answer: "First answer." })
    .mockResolvedValueOnce({ status: "unavailable" })
    .mockResolvedValueOnce({ status: "answered", answer: "Follow-up answer." })
    .mockResolvedValueOnce({ status: "answered", answer: "Last answer." });
  const root = document.createElement("section");
  root.innerHTML = html;
  const input = root.querySelector<HTMLInputElement>("#aura-input")!;
  const send = root.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!;
  const remaining = root.querySelector("[data-aura-follow-ups]")!;
  const cleanup = wireAura(root);
  const submit = (question: string) => {
    input.value = question;
    send.click();
  };

  submit("First question");
  await vi.waitFor(() =>
    expect(root.querySelector(".aura-assistant-message")?.textContent).toBe(questions[0]),
  );
  expect(remaining.textContent).toBe("");
  submit("Clarification reply");
  await vi.waitFor(() => expect(remaining.textContent).toBe("2 follow-ups left"));
  expect(root.textContent).toContain("First answer.");
  expect(input.disabled).toBe(false);
  submit("First follow-up");
  await vi.waitFor(() => expect(send.disabled).toBe(false));
  expect(input.value).toBe("First follow-up");
  expect(remaining.textContent).toBe("2 follow-ups left");
  send.click();
  await vi.waitFor(() => expect(remaining.textContent).toBe("1 follow-up left"));
  expect(input.disabled).toBe(false);
  submit("Second follow-up");
  await vi.waitFor(() => expect(remaining.textContent).toBe("0 follow-ups left"));
  expect(input.disabled).toBe(true);
  expect(send.disabled).toBe(true);
  expect(root.querySelectorAll(".aura-user-message")).toHaveLength(4);
  expect(clarify).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenLastCalledWith({
    data: {
      conversationId,
      question: "First question",
      clarification: { questions, reply: "Clarification reply" },
      answer: "First answer.",
      followUps: [{ question: "First follow-up", answer: "Follow-up answer." }],
      followUp: "Second follow-up",
    },
  });
  cleanup();
});

it("attaches the Cosmic reading from Ask Aura and lets the user remove it", () => {
  const source = document.createElement("section");
  source.innerHTML =
    '<span data-cosmic-rising>Aries</span><span data-cosmic-moon>Virgo</span><p data-cosmic-summary>You value quiet reflection.</p><a data-ask-aura="summary" href="/aura">Ask Aura</a><nav class="primary-nav"><a href="/aura">Aura</a></nav>';
  const menu = source.querySelector("nav a")!;
  expect(getAuraLinkContext("cosmic", menu, source)).toBeUndefined();
  const context = getAuraLinkContext("cosmic", source.querySelector("[data-ask-aura]")!, source);
  const root = document.createElement("section");
  root.innerHTML = html;
  const box = root.querySelector<HTMLElement>("[data-aura-context]")!;
  expect(box.hidden).toBe(true);
  const cleanup = wireAura(root, undefined, context);
  expect(box.hidden).toBe(false);
  expect(box.textContent).toContain("Context attached from Cosmic");
  expect(box.textContent).toContain("Aries rising · Moon in Virgo");
  expect(box.textContent).toContain("You value quiet reflection.");
  box.querySelector("button")!.click();
  expect(box.hidden).toBe(true);
  cleanup();
});

it("opens a clean Aura screen from the Today bottom menu", () => {
  const source = document.createElement("section");
  source.innerHTML =
    '<p data-today-overview>Make time for focused work.</p><nav class="primary-nav"><a href="/aura">Aura</a></nav>';
  const link = source.querySelector("a")!;
  expect(getAuraLinkContext("today", link, source)).toBeUndefined();
  const context = getAuraLinkContext("today", link, source);
  const root = document.createElement("section");
  root.innerHTML = html;
  const cleanup = wireAura(root, undefined, context);
  expect(root.querySelector(".palm-scroll")?.textContent?.trim()).toBe(
    "Please refrain from asking about a baby’s gender, death, or anything that could harm someone.",
  );
  cleanup();
});

it("uses the clicked Today priority as context", () => {
  const source = document.createElement("section");
  source.innerHTML =
    '<details class="today-priority"><span data-today-area>career</span><span data-today-recommendation>Plan the next step.</span><a data-ask-aura href="/aura">Ask Aura</a></details>';
  expect(getAuraLinkContext("today", source.querySelector("a")!, source)).toEqual({
    source: "Today",
    summary: "Career · Plan the next step.",
  });
});

it("uses highlighted reading text when opening Ask Aura", () => {
  const source = document.createElement("section");
  source.innerHTML =
    '<p data-today-overview>Focus on one task. Take a break.</p><a data-ask-aura href="/aura">Ask Aura</a>';
  document.body.append(source);
  const selection = document.getSelection()!;
  const range = document.createRange();
  range.setStart(source.querySelector("p")!.firstChild!, 19);
  range.setEnd(source.querySelector("p")!.firstChild!, 32);
  selection.addRange(range);
  try {
    expect(getAuraLinkContext("today", source.querySelector("a")!, source)).toEqual({
      source: "Today",
      summary: "Take a break.",
    });
  } finally {
    selection.removeAllRanges();
    source.remove();
  }
});

it.each(["tap", "Enter"])(
  "submits via %s and renders only the clarifying questions",
  async (method) => {
    const request = vi
      .mocked(askAuraClarification)
      .mockReset()
      .mockResolvedValue({
        status: "clarified",
        conversationId,
        questions: ["What is your main goal?"],
      });
    const root = document.createElement("section");
    root.innerHTML = html;
    const input = root.querySelector<HTMLInputElement>("#aura-input")!;
    const send = root.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!;
    const context = { source: "Today", summary: "Plan the next step." } as const;
    const cleanup = wireAura(root, undefined, context);
    input.value = "What should I focus on today?";
    if (method === "tap") send.click();
    else input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    send.click();
    await vi.waitFor(() =>
      expect(root.querySelectorAll(".aura-assistant-message")).toHaveLength(1),
    );
    expect(request).toHaveBeenCalledExactlyOnceWith({
      data: { question: "What should I focus on today?", context },
    });
    expect(root.querySelector(".aura-user-message")?.textContent).toBe(
      "What should I focus on today?",
    );
    cleanup();
  },
);
