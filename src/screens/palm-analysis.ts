import { getLatestPalmAnalysis, getTemporaryPalm } from "../palm/palm.functions";
import { supabase } from "../integrations/supabase/client";
import { hasNavigationPackage } from "../entry/entry.functions";
import { authHeaders, readPendingPalm } from "./palm-scan";
import { createPalmPdf } from "./palm-pdf";

type Line = { name: string; description: string; traits: string[] };
type Mount = {
  name: string;
  developmentLevel: string;
  description: string;
  notableSigns: string[];
};
type Milestone = {
  age: number;
  line: string;
  feature: string;
  interpretation: string;
  guidance: string;
};
type Decade = {
  ageStart: number;
  ageLabel: string;
  line: string;
  prediction: string;
  rulesMatched: string[];
};
type Presentation = {
  headline: string;
  summary: string;
  reading: {
    overview: string;
    loveAndBonds: string;
    mindAndCraft: string;
    vitalityAndPath: string;
  };
  lines: Line[];
  mounts: Mount[];
  archetype: { element: string; description: string };
  ageMilestones: Milestone[];
  decadePredictions: Decade[];
  secondaryInsights: Record<string, string>;
  limitations: string[];
};

async function loadSavedReading() {
  const pending = readPendingPalm(true);
  const headers = await authHeaders();
  if (pending) {
    try {
      const temporary = await getTemporaryPalm({ data: pending, ...(headers ? { headers } : {}) });
      if (
        temporary && typeof temporary === "object" && !Array.isArray(temporary) &&
        temporary["engineVersion"] === "gemini-palm-v1" && temporary["presentation"]
      ) return temporary;
    } catch {
      // A temporary result may have expired after being copied to the account.
    }
  }
  return getLatestPalmAnalysis(headers ? { headers } : {});
}

export function wirePalmAnalysis(root: HTMLElement) {
  const continueLink = root.querySelector<HTMLAnchorElement>(".palm-report-continue");
  const target = root.querySelector<HTMLElement>("[data-palm-results]");
  const summaryTitle = root.querySelector<HTMLElement>("[data-palm-summary-title]");
  const summaryCopy = root.querySelector<HTMLElement>("[data-palm-summary-copy]");
  const downloadButton = root.querySelector<HTMLButtonElement>("[data-palm-download]");
  const shareButton = root.querySelector<HTMLButtonElement>("[data-palm-share]");
  const shareStatus = root.querySelector<HTMLElement>("[data-palm-share-status]");
  let pdf: File | undefined;
  let active = true;
  let unsubscribeAuth: (() => void) | undefined;
  if (continueLink) {
    let revision = 0;
    const updateContinueDestination = async () => {
      const request = ++revision;
      try {
        const { data } = await supabase.auth.getSession();
        if (active && request === revision) {
          const hasPackage = data.session ? await hasNavigationPackage().catch(() => false) : false;
          if (active && request === revision) {
            continueLink.href = !data.session ? "/sign-in" : hasPackage ? "/today" : "/cosmic";
          }
        }
      } catch {
        if (active && request === revision) continueLink.href = "/sign-in";
      }
    };
    void updateContinueDestination();
    const { data } = supabase.auth.onAuthStateChange(() => {
      void updateContinueDestination();
    });
    unsubscribeAuth = () => data.subscription.unsubscribe();
  }
  if (!target) return;

  const append = (parent: HTMLElement, tag: string, value: string, className?: string) => {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    parent.append(node);
    return node;
  };
  const area = (number: string, title: string, id: string) => {
    const section = document.createElement("section");
    section.className = "palm-report-area";
    section.setAttribute("aria-labelledby", id);
    const header = document.createElement("div");
    header.className = "palm-area-heading";
    append(header, "span", number, "palm-area-number").setAttribute("aria-hidden", "true");
    append(header, "h2", title, "").id = id;
    section.append(header);
    target.append(section);
    return section;
  };
  const reportCard = (
    parent: HTMLElement,
    title: string,
    text: string,
    details?: Array<[string, string]>,
  ) => {
    const article = document.createElement("article");
    article.className = "palm-report-card";
    append(article, "h3", title);
    if (text) append(article, "p", text);
    if (details?.length) {
      const list = document.createElement("dl");
      list.className = "palm-report-list";
      for (const [label, value] of details) {
        const row = document.createElement("div");
        append(row, "dt", label);
        append(row, "dd", value);
        list.append(row);
      }
      article.append(list);
    }
    parent.append(article);
    return article;
  };
  const formatInsightLabel = (key: string) =>
    key
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/^./, (letter) => letter.toUpperCase());

  const render = (reading: Presentation) => {
    if (summaryTitle) summaryTitle.textContent = reading.headline;
    if (summaryCopy) {
      summaryCopy.textContent = reading.summary;
      summaryCopy.hidden = false;
    }

    const narrative = area("01", "Readings", "palm-reading-heading");
    reportCard(narrative, `${reading.archetype.element} hand`, reading.archetype.description);
    reportCard(narrative, "Overview", reading.reading.overview);
    reportCard(narrative, "Love & bonds", reading.reading.loveAndBonds);
    reportCard(narrative, "Mind & craft", reading.reading.mindAndCraft);
    reportCard(narrative, "Vitality & path", reading.reading.vitalityAndPath);
    if (Object.values(reading.secondaryInsights).some(Boolean)) {
      reportCard(
        narrative,
        "More to notice",
        "Additional traditional associations from the visible palm.",
        Object.entries(reading.secondaryInsights)
          .filter((entry): entry is [string, string] => Boolean(entry[1]))
          .map(([label, value]) => [formatInsightLabel(label), value]),
      );
    }
    const linesArea = area("02", "Lines & Mounts", "palm-lines-heading");
    const lines = document.createElement("div");
    lines.className = "palm-lines";
    append(lines, "h3", "Palm lines");
    for (const line of reading.lines) {
      const article = document.createElement("article");
      article.className = "palm-line-card";
      const heading = document.createElement("div");
      heading.className = "palm-line-card-heading";
      append(heading, "h4", line.name);
      append(heading, "span", line.traits.join(" · "));
      article.append(heading);
      append(article, "p", line.description);
      lines.append(article);
    }
    linesArea.append(lines);
    const mounts = document.createElement("article");
    mounts.className = "palm-report-card";
    append(mounts, "h3", "Mounts");
    append(
      mounts,
      "p",
      "The raised areas add context to the lines and their traditional associations.",
    );
    const mountList = document.createElement("dl");
    mountList.className = "palm-report-list";
    for (const mount of reading.mounts) {
      const row = document.createElement("div");
      append(row, "dt", `${mount.name} · ${mount.developmentLevel}`);
      append(row, "dd", [mount.description, ...mount.notableSigns].filter(Boolean).join(" "));
      mountList.append(row);
    }
    mounts.append(mountList);
    linesArea.append(mounts);

    const ages = area("03", "Age Timelines", "palm-ages-heading");
    append(
      ages,
      "p",
      "From age 10 onwards. These decade themes are reflective prompts, not fixed events or predictions of lifespan.",
      "palm-area-note",
    );
    const timeline = document.createElement("ol");
    timeline.className = "palm-decade-timeline";
    timeline.setAttribute("aria-label", "Decade-by-decade palm reading");
    for (const decade of reading.decadePredictions) {
      const item = document.createElement("li");
      append(item, "span", decade.ageLabel, "palm-age");
      append(item, "h3", decade.line);
      append(item, "p", decade.prediction);
      timeline.append(item);
    }
    ages.append(timeline);
    if (reading.ageMilestones.length) {
      reportCard(
        ages,
        "Particular-age readings",
        "Specific themes suggested by the visible features. They are possibilities for reflection, not guaranteed events.",
        reading.ageMilestones.map((item) => [
          `Age ${item.age} · ${item.line}`,
          `${item.interpretation} ${item.guidance}`,
        ]),
      ).classList.add("palm-age-highlights");
    }
    for (const limitation of reading.limitations) {
      if (
        limitation.trim().toLocaleLowerCase() ===
        "traditional palmistry is reflective, not a scientifically established prediction."
      )
        continue;
      append(target, "p", limitation, "palm-result-note");
    }
    pdf = undefined;
    if (downloadButton) downloadButton.disabled = false;
    if (shareButton) shareButton.disabled = false;
  };

  const getPdf = () => (pdf ??= createPalmPdf(root));
  const downloadPdf = () => {
    if (!shareStatus) return;
    try {
      const file = getPdf();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      shareStatus.textContent = "Palm reading PDF downloaded.";
    } catch {
      shareStatus.textContent = "The PDF could not be prepared. Please try again.";
    }
  };
  const sharePdf = async () => {
    if (!shareStatus) return;
    shareStatus.textContent = "";
    try {
      const file = getPdf();
      const data = { files: [file], title: "AURALIGN Palm Reading" };
      if (navigator.share && navigator.canShare?.(data)) {
        await navigator.share(data);
        return;
      }
      const message = `${summaryTitle?.textContent ?? "My AURALIGN palm reading"} — ${summaryCopy?.textContent ?? ""}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
      shareStatus.textContent = "To share the PDF, download it first and attach it in WhatsApp.";
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        shareStatus.textContent = "The reading could not be shared. Try downloading the PDF.";
    }
  };
  const shareHandler = () => void sharePdf();
  downloadButton?.addEventListener("click", downloadPdf);
  shareButton?.addEventListener("click", shareHandler);

  const load = async () => {
    target.textContent = "Loading your reading…";
    try {
      const saved = await loadSavedReading();
      if (!active) return;
      target.replaceChildren();
      if (
        saved &&
        typeof saved === "object" &&
        !Array.isArray(saved) &&
        saved["engineVersion"] === "gemini-palm-v1" &&
        saved["presentation"] &&
        typeof saved["presentation"] === "object"
      ) {
        render(saved["presentation"] as unknown as Presentation);
        return;
      }
      append(
        target,
        "p",
        saved && typeof saved === "object" && !Array.isArray(saved) && "expired" in saved
          ? "This temporary reading has expired. Start a new palm scan for another reading."
          : "Complete a palm scan to see your reading here.",
        "palm-result-note",
      );
      const link = append(target, "a", "Open Palm Scan") as HTMLAnchorElement;
      link.href = "/palm-scan";
      link.className = "palm-report-link";
    } catch {
      if (!active) return;
      target.replaceChildren();
      append(
        target,
        "p",
        "Couldn’t load this palm reading. Open it in the same browser session and try again.",
        "palm-result-note",
      );
      const retry = append(target, "button", "Try again") as HTMLButtonElement;
      retry.type = "button";
      retry.className = "palm-reading-retry";
      retry.addEventListener("click", () => void load(), { once: true });
    }
  };
  void load();
  return () => {
    active = false;
    unsubscribeAuth?.();
    downloadButton?.removeEventListener("click", downloadPdf);
    shareButton?.removeEventListener("click", shareHandler);
  };
}
