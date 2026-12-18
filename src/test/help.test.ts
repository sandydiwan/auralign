import { describe, expect, it, vi } from "vitest";
import screenHtml from "@/screens/help.html?raw";
import { selectRating, selectTopic, wireHelp } from "@/screens/help";
import { submitFeedback } from "@/feedback.functions";

vi.mock("@/feedback.functions", () => ({ submitFeedback: vi.fn() }));

it("sends the selected feedback and thanks the user after a successful retry", async () => {
  const submit = vi
    .mocked(submitFeedback)
    .mockRejectedValueOnce(new Error("Network error"))
    .mockResolvedValueOnce({ ok: true });
  const root = renderScreen();
  const cleanup = wireHelp(root);
  const text = root.querySelector<HTMLTextAreaElement>("#feedback-text")!;
  const send = root.querySelector<HTMLButtonElement>("[data-send-feedback]")!;
  const status = root.querySelector("[data-feedback-status]")!;
  selectRating(root, 4);
  selectTopic(root, "Cosmic");
  text.value = "  The chart was helpful.  ";
  send.click();
  send.click();
  expect(submit).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(status.textContent).toContain("Please try again"));
  expect(text.value).toContain("The chart was helpful.");
  send.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Thank you for your feedback"));
  expect(submit).toHaveBeenLastCalledWith({
    data: { score: 4, section: "Cosmic", feedback: "The chart was helpful." },
  });
  expect(text.value).toBe("");
  cleanup();
});

function renderScreen(): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = screenHtml;
  return host;
}

function ratingButtons(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('button[aria-label^="Rate "]'));
}

function pressedRatings(root: HTMLElement): number[] {
  return ratingButtons(root)
    .filter((btn) => btn.getAttribute("aria-pressed") === "true")
    .map((btn) => Number(/Rate (\d) of 5/.exec(btn.getAttribute("aria-label") ?? "")?.[1]));
}

describe("Help feedback rating", () => {
  it("highlights only 5 by default", () => {
    const root = renderScreen();
    expect(ratingButtons(root)).toHaveLength(5);
    expect(pressedRatings(root)).toEqual([5]);
  });

  it("moves the highlight to the tapped number only", () => {
    const root = renderScreen();
    const cleanup = wireHelp(root);

    ratingButtons(root)[1]!.click(); // tap 2
    expect(pressedRatings(root)).toEqual([2]);

    ratingButtons(root)[3]!.click(); // tap 4
    expect(pressedRatings(root)).toEqual([4]);

    cleanup();
  });

  it("selectRating leaves every other number unpressed", () => {
    const root = renderScreen();
    selectRating(root, 1);
    expect(pressedRatings(root)).toEqual([1]);
    expect(ratingButtons(root)[0]!.style.background).toBe("rgb(215, 184, 74)");
    expect(ratingButtons(root)[4]!.style.background).toBe("transparent");
  });
});

describe("Help feedback topics", () => {
  function topicButtons(root: HTMLElement): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll<HTMLButtonElement>("[data-topics] button"));
  }

  function pressedTopics(root: HTMLElement): string[] {
    return topicButtons(root)
      .filter((btn) => btn.getAttribute("aria-pressed") === "true")
      .map((btn) => btn.textContent?.trim() ?? "");
  }

  it("highlights only Today by default", () => {
    const root = renderScreen();
    expect(topicButtons(root).map((b) => b.textContent?.trim())).toEqual([
      "Today",
      "Cosmic",
      "AURA",
      "Palm reading",
      "Something else",
    ]);
    expect(pressedTopics(root)).toEqual(["Today"]);
  });

  it("moves the highlight to the tapped topic only", () => {
    const root = renderScreen();
    const cleanup = wireHelp(root);

    topicButtons(root)[2]!.click(); // tap AURA
    expect(pressedTopics(root)).toEqual(["AURA"]);

    topicButtons(root)[4]!.click(); // tap Something else
    expect(pressedTopics(root)).toEqual(["Something else"]);

    cleanup();
  });

  it("selectTopic leaves every other chip unpressed", () => {
    const root = renderScreen();
    selectTopic(root, "Cosmic");
    expect(pressedTopics(root)).toEqual(["Cosmic"]);
  });
});

describe("Help section selection", () => {
  it("moves the active section between Feedback and FAQ on tap", () => {
    const root = renderScreen();
    const cleanup = wireHelp(root);
    const feedback = root.querySelector<HTMLAnchorElement>('a[href="#help-feedback"]');
    const faq = root.querySelector<HTMLAnchorElement>('a[href="#help-faq"]');
    if (!feedback || !faq) throw new Error("Missing help section links");
    feedback.click();
    expect(feedback.getAttribute("aria-current")).toBe("location");
    expect(faq.hasAttribute("aria-current")).toBe(false);
    faq.click();
    expect(faq.getAttribute("aria-current")).toBe("location");
    expect(feedback.hasAttribute("aria-current")).toBe(false);
    cleanup();
  });
});
