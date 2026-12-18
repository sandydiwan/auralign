import { submitFeedback } from "../feedback.functions";

const RATE_SELECTOR = 'button[aria-label^="Rate "]';
const RATE_LABEL = /^Rate (\d) of 5$/;
const TOPIC_SELECTOR = "[data-topics] button";
const SECTION_SELECTOR = ".help-section-link";

const SELECTED = { border: "1px solid #D7B84A", background: "#D7B84A", color: "#071426" };
const UNSELECTED = {
  border: "1px solid rgba(174, 183, 197, 0.4)",
  background: "transparent",
  color: "#F4F0E5",
};
const TOPIC_SELECTED = { border: "1px solid #D7B84A", color: "#E7D58B" };
const TOPIC_UNSELECTED = { border: "1px solid rgba(174, 183, 197, 0.32)", color: "#F4F0E5" };

/** Highlight exactly one rating button; all others return to the outline style. */
export function selectRating(root: HTMLElement, rating: number): void {
  root.querySelectorAll<HTMLButtonElement>(RATE_SELECTOR).forEach((btn) => {
    const match = RATE_LABEL.exec(btn.getAttribute("aria-label") ?? "");
    const isSelected = match !== null && Number(match[1]) === rating;
    btn.setAttribute("aria-pressed", String(isSelected));
    const s = isSelected ? SELECTED : UNSELECTED;
    btn.style.border = s.border;
    btn.style.background = s.background;
    btn.style.color = s.color;
  });
}

/** Highlight exactly one topic chip; all others return to the outline style. */
export function selectTopic(root: HTMLElement, topic: string): void {
  root.querySelectorAll<HTMLButtonElement>(TOPIC_SELECTOR).forEach((btn) => {
    const isSelected = btn.textContent?.trim() === topic;
    btn.setAttribute("aria-pressed", String(isSelected));
    const s = isSelected ? TOPIC_SELECTED : TOPIC_UNSELECTED;
    btn.style.border = s.border;
    btn.style.color = s.color;
  });
}

export function wireHelp(root: HTMLElement): () => void {
  const send = root.querySelector<HTMLButtonElement>("[data-send-feedback]");
  const feedback = root.querySelector<HTMLTextAreaElement>("#feedback-text");
  const status = root.querySelector<HTMLElement>("[data-feedback-status]");
  let mounted = true;
  const submit = async () => {
    if (!send || !feedback || !status || send.disabled) return;
    const rating = root.querySelector(`${RATE_SELECTOR}[aria-pressed="true"]`);
    const topic = root.querySelector(`${TOPIC_SELECTOR}[aria-pressed="true"]`);
    const score = Number(RATE_LABEL.exec(rating?.getAttribute("aria-label") ?? "")?.[1]);
    const section = topic?.textContent?.trim();
    status.hidden = false;
    if (!score || !section) {
      status.textContent = "Choose a rating and topic.";
      return;
    }
    send.disabled = true;
    feedback.readOnly = true;
    status.textContent = "Sending feedback…";
    try {
      await submitFeedback({ data: { score, section, feedback: feedback.value.trim() } });
      if (!mounted) return;
      feedback.value = "";
      status.textContent = "Thank you for your feedback";
    } catch {
      if (mounted) status.textContent = "Feedback could not be sent. Please try again.";
    } finally {
      if (mounted) {
        send.disabled = false;
        feedback.readOnly = false;
      }
    }
  };
  const selectSection = (hash: string) => {
    const selected = hash === "#help-feedback" ? hash : "#help-faq";
    root.querySelectorAll<HTMLAnchorElement>(SECTION_SELECTOR).forEach((link) => {
      if (link.getAttribute("href") === selected) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };
  const onHashChange = () => selectSection(window.location.hash);
  onHashChange();
  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const sectionLink = target.closest<HTMLAnchorElement>(SECTION_SELECTOR);
    if (sectionLink && root.contains(sectionLink)) {
      selectSection(sectionLink.getAttribute("href") ?? "");
      return;
    }
    const rateBtn = target.closest<HTMLButtonElement>(RATE_SELECTOR);
    if (rateBtn && root.contains(rateBtn)) {
      const match = RATE_LABEL.exec(rateBtn.getAttribute("aria-label") ?? "");
      if (match) selectRating(root, Number(match[1]));
      return;
    }
    const topicBtn = target.closest<HTMLButtonElement>(TOPIC_SELECTOR);
    if (topicBtn && root.contains(topicBtn)) {
      selectTopic(root, topicBtn.textContent?.trim() ?? "");
    }
  };
  root.addEventListener("click", onClick);
  send?.addEventListener("click", submit);
  window.addEventListener("hashchange", onHashChange);
  return () => {
    mounted = false;
    send?.removeEventListener("click", submit);
    root.removeEventListener("click", onClick);
    window.removeEventListener("hashchange", onHashChange);
  };
}
