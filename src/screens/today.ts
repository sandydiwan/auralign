import { getTodayPrediction } from "../today.functions";

import { createTodayPdf } from "./today-pdf";

type Result = Awaited<ReturnType<typeof getTodayPrediction>>;
type Completed = Extract<Result, { status: "completed" }>;

const messages = {
  ineligible: "Daily predictions are included with eligible Aura packages.",
  unavailable: "Today is unavailable. Please try again.",
  pending: "We’re generating your daily prediction. Please wait a moment.",
  attempt_used:
    "Today’s prediction could not be completed. A new attempt will be available on your next eligible day.",
  retry_available: "Today’s astrology data could not be prepared. You can retry.",
  missing_birth: "Add your birth details to get a daily prediction.",
  unknown_time: "Add your birth time to calculate the running Dashas for today.",
  missing_chart: "",
  missing_prompt: "The daily prediction prompt is not configured.",
  calls_disabled: "Live daily prediction generation is disabled in this local preview.",
  limited:
    "The astrology service is busy or has reached its request limit. Please try again later.",
  astrology_failed: "We couldn’t retrieve your running Dashas. You can retry.",
  openai_failed:
    "We couldn’t generate your daily prediction. A new attempt will be available on your next eligible day.",
  invalid_output:
    "Today’s prediction could not be displayed because the generated reading was incomplete.",
  save_failed: "We couldn’t save your daily prediction. Check again in a moment.",
  invalid_timezone: "Your browser’s timezone could not be recognized.",
} satisfies Record<Exclude<Result["status"], "completed">, string>;

export function wireToday(root: HTMLElement) {
  if (!root.querySelector("[data-today-card]")) return;
  const field = <T extends HTMLElement = HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-today-${name}]`)!;
  const status = field("status");
  const retry = field<HTMLButtonElement>("retry");
  const action = field<HTMLAnchorElement>("action");
  const shareButton = field<HTMLButtonElement>("share-button");
  const downloadButton = field<HTMLButtonElement>("download");
  const shareStatus = field("share-status");
  let pdf: File | undefined;
  let mounted = true;
  let statusTimer: ReturnType<typeof setTimeout> | undefined;

  function display({ date, displayName, packageName, prediction }: Completed) {
    const dateText = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      weekday: "long",
      day: "numeric",
      month: "long",
    }).formatToParts(new Date(`${date}T00:00:00Z`));
    const weekday = dateText.find(({ type }) => type === "weekday")?.value;
    const day = dateText.find(({ type }) => type === "day")?.value;
    const month = dateText.find(({ type }) => type === "month")?.value;
    const dateLabel = `${weekday} · ${day} ${month}`;
    field("date").textContent = dateLabel;
    field("date").hidden = false;
    field("badge").textContent = packageName ?? "";
    field("badge").hidden = !packageName;
    field("greeting").textContent = displayName ? `Hello, ${displayName}` : "Hello";
    field("greeting").hidden = false;
    field("overview").textContent = prediction.daily_overview;
    field("overview").hidden = false;
    const count = prediction.priorities.length;
    field("title").textContent =
      count === 3 ? "Today’s three priorities" : "Today’s two priorities";
    field("count").textContent = `${count} of 6 life areas`;
    const template = field<HTMLTemplateElement>("card");
    field("cards").replaceChildren(
      ...prediction.priorities.map((priority, index) => {
        const card = template.content.cloneNode(true) as DocumentFragment;
        const fill = (name: string, value: string) => {
          card.querySelector(`[data-today-${name}]`)!.textContent = value;
        };
        fill("area", priority.life_area);
        fill("number", `Priority ${index + 1}`);
        fill("recommendation", priority.action);
        fill("why", priority.why_today);
        fill("reading", priority.reading_headline);
        card.querySelectorAll("[data-today-paragraph]").forEach((p, i) => {
          p.textContent = priority.deeper_reading[i]!;
        });
        return card;
      }),
    );
    field("header").hidden = false;
    try {
      pdf = createTodayPdf(date, dateLabel, prediction);
    } catch {
      shareStatus.textContent = "The PDF could not be prepared.";
      shareButton.disabled = true;
      downloadButton.disabled = true;
    }
    field("share").hidden = false;
    status.textContent = "";
  }

  async function sharePdf() {
    if (!pdf) return;
    shareStatus.textContent = "";
    const data = { files: [pdf] };
    try {
      if (navigator.share && navigator.canShare?.(data)) {
        await navigator.share(data);
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    if (mounted) shareStatus.textContent = "Use Download PDF, then attach the file in WhatsApp.";
  }

  function downloadPdf() {
    if (!pdf) return;
    const url = URL.createObjectURL(pdf);
    const link = document.createElement("a");
    link.href = url;
    link.download = pdf.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function load(explicitRetry = false, statusOnly = false) {
    retry.hidden = true;
    action.hidden = true;
    if (!statusOnly) status.textContent = messages.pending;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const result = await getTodayPrediction({
      data: { timezone, retry: explicitRetry, ...(statusOnly ? { statusOnly } : {}) },
    }).catch(() => ({ status: "unavailable" }) as const);
    if (!mounted) return;
    if (result.status === "completed") {
      display(result);
      return;
    }

    status.textContent = messages[result.status];
    switch (result.status) {
      case "ineligible":
        action.href = "/aura-pro";
        action.textContent = "View Aura packages";
        break;
      case "missing_birth":
      case "unknown_time":
        action.href = "/birth-details";
        action.textContent = "Edit birth details";
        break;
      case "pending":
        statusTimer = setTimeout(() => void load(false, true), 4000);
        return;
      case "save_failed":
      case "unavailable":
      case "limited":
      case "astrology_failed":
      case "retry_available":
        retry.hidden = false;
        return;
      default:
        return;
    }
    action.hidden = false;
  }

  const onRetry = () => void load(true);
  retry.addEventListener("click", onRetry);
  shareButton.addEventListener("click", sharePdf);
  downloadButton.addEventListener("click", downloadPdf);
  void load();
  return () => {
    mounted = false;
    clearTimeout(statusTimer);
    retry.removeEventListener("click", onRetry);
    shareButton.removeEventListener("click", sharePdf);
    downloadButton.removeEventListener("click", downloadPdf);
  };
}
