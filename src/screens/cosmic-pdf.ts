import { jsPDF } from "jspdf";

const title = "AURALIGN Cosmic Analysis";
const filename = "Auralign-Cosmic-Analysis.pdf";

export function createCosmicPdf(root: HTMLElement) {
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  pdf.setProperties({ title });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 44;
  const lineHeight = 15;
  let y = margin;

  const read = (selector: string) => root.querySelector(selector)?.textContent?.trim() ?? "";

  function reserve(space: number) {
    if (y + space <= height - margin) return;
    pdf.addPage();
    y = margin;
  }

  function paragraph(value: string) {
    if (!value) return;
    pdf.setFont("helvetica", "normal").setFontSize(11).setTextColor("#233147");
    const lines: string[] = pdf.splitTextToSize(value, width - 2 * margin);
    for (const line of lines) {
      reserve(lineHeight);
      pdf.text(line, margin, y);
      y += lineHeight;
    }
    y += 7;
  }

  function heading(value: string, size = 14) {
    reserve(size + 15 + lineHeight * 2);
    pdf.setFont("helvetica", "bold").setFontSize(size).setTextColor("#805A0E");
    pdf.text(value, margin, y);
    y += size + 5;
  }

  heading(title, 22);
  paragraph(read("[data-cosmic-birth]"));
  heading("Natal chart");
  paragraph(
    `Rising sign: ${read("[data-cosmic-rising]")}   |   Moon sign: ${read("[data-cosmic-moon]")}`,
  );

  const size = 230;
  const left = (width - size) / 2;
  const point = (coordinate: number) => (coordinate * size) / 300;
  pdf.setDrawColor("#A17B25").setLineWidth(0.7);
  pdf.rect(left, y, size, size);
  const chartLine = (x1: number, y1: number, x2: number, y2: number) =>
    pdf.line(left + point(x1), y + point(y1), left + point(x2), y + point(y2));
  chartLine(0, 0, 300, 300);
  chartLine(300, 0, 0, 300);
  chartLine(150, 0, 300, 150);
  chartLine(300, 150, 150, 300);
  chartLine(150, 300, 0, 150);
  chartLine(0, 150, 150, 0);
  pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor("#233147");
  for (const label of root.querySelectorAll("[data-cosmic-chart] text")) {
    const x = Number(label.getAttribute("x"));
    const row = Number(label.getAttribute("y"));
    pdf.text(label.textContent ?? "", left + point(x), y + point(row), { align: "center" });
  }
  y += size + 20;
  paragraph("North Indian chart · Whole-sign houses");

  heading("In plain language");
  paragraph(read("[data-cosmic-phrase]"));
  paragraph(read("[data-cosmic-summary]"));

  heading("Planetary placements");
  for (const placement of root.querySelectorAll(".cosmic-placement")) {
    heading(placement.querySelector("strong")?.textContent ?? "", 11);
    for (const detail of placement.querySelectorAll("div, p")) {
      paragraph(detail.textContent ?? "");
    }
  }

  heading("Personality report");
  for (const section of root.querySelectorAll("[data-cosmic-report] > *")) {
    if (section.tagName === "H3") heading(section.textContent ?? "", 12);
    else paragraph(section.textContent ?? "");
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor("#667085");
    pdf.text(`AURALIGN  ·  ${page} / ${pages}`, width - margin, height - 25, { align: "right" });
  }
  return new File([pdf.output("arraybuffer")], filename, { type: "application/pdf" });
}
