import { getCosmic } from "../cosmic.functions";

import { prepareAuraDashas } from "../aura-dashas.functions";
import { createCosmicPdf } from "./cosmic-pdf";

type Result = Awaited<ReturnType<typeof getCosmic>>;
type Chart = Extract<Result, { status: "chart" }>;
type Report = Extract<Result, { status: "report" }>["report"];

const houseCenters = [
  [150, 76],
  [75, 28],
  [28, 76],
  [76, 150],
  [28, 224],
  [75, 272],
  [150, 224],
  [225, 272],
  [272, 224],
  [224, 150],
  [272, 76],
  [225, 28],
];
const abbreviations: Record<string, string> = {
  Ascendant: "Asc",
  Sun: "Su",
  Moon: "Mo",
  Mars: "Ma",
  Mercury: "Me",
  Jupiter: "Ju",
  Venus: "Ve",
  Saturn: "Sa",
  Rahu: "Ra",
  Ketu: "Ke",
};
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
const generating = "We’re generating your Cosmic analysis. Please wait a moment.";

export function wireCosmic(root: HTMLElement) {
  const node = (name: string) => root.querySelector<HTMLElement>(`[data-cosmic-${name}]`)!;
  const retry = node("retry");
  const reportRetry = node("report-retry");
  const share = node("share");
  const download = node("download");
  const shareStatus = node("share-status");
  const status = node("status");
  let chart: Chart | undefined;
  let pdf: File | undefined;
  let mounted = true;

  function renderChart({ birth, placements }: Chart) {
    const ascendant = placements.find(({ name }) => name === "Ascendant")!;
    const moon = placements.find(({ name }) => name === "Moon")!;
    node("birth").textContent = [
      dateFormat.format(new Date(`${birth.date}T00:00:00Z`)),
      birth.time?.slice(0, 5),
      [birth.city, birth.country].filter(Boolean).join(", "),
    ]
      .filter(Boolean)
      .join(" · ");
    node("rising").textContent = ascendant.zodiac_sign_name;
    node("moon").textContent = moon.zodiac_sign_name;

    const svg = root.querySelector<SVGSVGElement>("[data-cosmic-chart]")!;
    svg.setAttribute(
      "aria-label",
      `North Indian natal chart with ${ascendant.zodiac_sign_name} rising`,
    );
    const [signs, planets] = Array.from(svg.querySelectorAll("g"));
    const label = (x: number, y: number, value: string) => {
      const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
      text.setAttribute("x", String(x));
      text.setAttribute("y", String(y));
      text.textContent = value;
      return text;
    };
    signs!.replaceChildren(
      ...houseCenters.map(([x, y], index) =>
        label(x!, y! - 10, String(((ascendant.current_sign + index - 1) % 12) + 1)),
      ),
    );
    planets!.replaceChildren(
      ...houseCenters.flatMap(([x, y], index) => {
        const names = placements.filter(({ house_number }) => house_number === index + 1);
        return Array.from({ length: Math.ceil(names.length / 3) }, (_, row) =>
          label(
            x!,
            y! + 4 + row * 12,
            names
              .slice(row * 3, row * 3 + 3)
              .map(({ name }) => abbreviations[name])
              .join(" "),
          ),
        );
      }),
    );

    node("placements").replaceChildren(
      ...placements
        .filter(({ name }) => name !== "Ascendant")
        .map((placement) => {
          const row = document.createElement("div");
          const title = document.createElement("strong");
          const detail = document.createElement("div");
          const degrees =
            "normDegree" in placement && typeof placement.normDegree === "number"
              ? ` · ${placement.normDegree.toFixed(2)}°`
              : "";
          row.className = "cosmic-placement";
          row.dataset["planet"] = placement.name.toLowerCase();
          title.textContent = placement.name;
          detail.textContent = `${placement.zodiac_sign_name} · House ${placement.house_number}${degrees}`;
          row.append(title, detail);
          return row;
        }),
    );
  }

  function renderReport(report: Report) {
    node("phrase").textContent = report.plain_language.personality_phrase;
    node("summary").textContent = report.plain_language.personality_summary;
    for (const [planet, interpretation] of Object.entries(report.planetary_interpretations)) {
      const row = Array.from(root.querySelectorAll<HTMLElement>("[data-planet]")).find(
        (entry) => entry.dataset["planet"] === planet,
      );
      if (!row || typeof interpretation !== "string") continue;
      const paragraph = document.createElement("p");
      paragraph.textContent = interpretation;
      row.append(paragraph);
    }
    const personality = report.personality_report;
    const sections = "identity_and_self_expression" in personality
      ? [
          ["Core personality", personality.core_personality],
          ["Identity & Self-Expression", personality.identity_and_self_expression],
          ["Money, Career and ambition", personality.money_career_and_ambition],
          ["Love and relationships", personality.love_and_relationships],
          ["Values, Causes & Culture", personality.values_causes_and_culture],
          ["Natural strengths", personality.natural_strengths],
          ["Growth opportunities", personality.growth_opportunities],
          ["Closing reflection", personality.closing_reflection],
        ] as const
      : Object.entries(personality).map(([key, value]) =>
          [key[0]!.toUpperCase() + key.slice(1).replaceAll("_", " "), value] as const);
    for (const [title, value] of sections) {
      const heading = document.createElement("h3");
      heading.textContent = title;
      const paragraph = document.createElement("p");
      paragraph.textContent =
        typeof value === "string"
          ? value
          : value.map(({ title, description }) => `${title} — ${description}`).join("\n\n");
      node("report").append(heading, paragraph);
    }
  }

  function downloadPdf() {
    try {
      const file = (pdf ??= createCosmicPdf(root));
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      shareStatus.textContent = "Attach the downloaded PDF in WhatsApp to share it.";
    } catch {
      shareStatus.textContent = "The PDF could not be downloaded. Please try again.";
    }
  }

  async function sharePdf() {
    shareStatus.textContent = "";
    if (!pdf) {
      shareStatus.textContent = "The PDF could not be prepared. Try Download PDF.";
      return;
    }
    try {
      const files = [pdf];
      if (!navigator.share || !navigator.canShare?.({ files })) {
        shareStatus.textContent =
          "This browser does not support direct PDF sharing. You can download the PDF and attach it in WhatsApp.";
        return;
      }
      await navigator.share({ files });
    } catch (error) {
      if (mounted && !(error instanceof DOMException && error.name === "AbortError")) {
        shareStatus.textContent = "Select Download PDF, then attach the file in WhatsApp.";
      }
    }
  }

  async function loadReport() {
    if (!chart) return;
    reportRetry.hidden = true;
    status.textContent = generating;
    const result = await getCosmic({ data: "report" }).catch(() => null);
    if (!mounted) return;
    if (result?.status === "report") {
      renderChart(chart);
      renderReport(result.report);
      try {
        pdf = createCosmicPdf(root);
      } catch {
        shareStatus.textContent = "The PDF could not be prepared. Try Download PDF.";
      }
      node("content").hidden = false;
      status.textContent = "";
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const fillDashas = async () => {
            while (mounted) {
              const more = await prepareAuraDashas({ data: result.birthDetailId });
              if (!more) return;
            }
          };
          void fillDashas().catch(() => undefined);
        });
      });
    } else {
      status.textContent =
        result?.status === "pending"
          ? "Your Cosmic analysis is still being generated. Try again in a moment."
          : "Your Cosmic analysis could not be completed. Please try again.";
      reportRetry.hidden = false;
    }
  }

  async function loadChart() {
    retry.hidden = true;
    node("edit").hidden = true;
    status.textContent = generating;
    const result = await getCosmic({ data: "D1" }).catch(() => null);
    if (!mounted) return;
    switch (result?.status) {
      case "chart":
        chart = result;
        void loadReport();
        return;
      case "missing_birth":
        status.textContent = "Add your birth details to create your natal chart.";
        break;
      case "unknown_time":
        status.textContent = "Enter your birth time to calculate your natal chart and houses.";
        break;
      case "pending":
        status.textContent = "Your natal chart is being prepared. Try again in a moment.";
        break;
      case "limited":
        status.textContent =
          "The chart service has reached its request limit. Please try again later.";
        break;
      default:
        status.textContent =
          "Your natal chart could not be loaded. Check that you’re signed in and try again.";
    }
    node("edit").hidden = result?.status !== "missing_birth" && result?.status !== "unknown_time";
    retry.hidden = !node("edit").hidden;
  }

  retry.addEventListener("click", loadChart);
  reportRetry.addEventListener("click", loadReport);
  share.addEventListener("click", sharePdf);
  download.addEventListener("click", downloadPdf);
  void loadChart();
  return () => {
    mounted = false;
    retry.removeEventListener("click", loadChart);
    reportRetry.removeEventListener("click", loadReport);
    share.removeEventListener("click", sharePdf);
    download.removeEventListener("click", downloadPdf);
  };
}
