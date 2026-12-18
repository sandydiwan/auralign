import { jsPDF } from "jspdf";

const title = "AURALIGN Palm Reading";
const filename = "Auralign-Palm-Reading.pdf";

export function createPalmPdf(root: HTMLElement) {
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  pdf.setProperties({ title });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 44;
  const lineHeight = 15;
  let y = margin;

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
    if (!value) return;
    reserve(size + 15 + lineHeight * 2);
    pdf.setFont("helvetica", "bold").setFontSize(size).setTextColor("#805A0E");
    pdf.text(value, margin, y);
    y += size + 5;
  }

  heading(title, 22);
  paragraph(root.querySelector("[data-palm-summary-title]")?.textContent?.trim() ?? "");
  paragraph(root.querySelector("[data-palm-summary-copy]")?.textContent?.trim() ?? "");

  for (const section of root.querySelectorAll<HTMLElement>("[data-palm-results] .palm-report-area")) {
    heading(section.querySelector(".palm-area-heading h2")?.textContent?.trim() ?? "");
    const content = section.querySelectorAll<HTMLElement>(
      ".palm-report-card h3, .palm-line-card h4, .palm-decade-timeline .palm-age, .palm-decade-timeline h3, .palm-lines > h3, .palm-report-list dt, .palm-line-card-heading span, .palm-report-card > p, .palm-line-card > p, .palm-decade-timeline li > p, .palm-report-list dd, .palm-area-note",
    );
    for (const item of content) {
      const value = item.textContent?.trim() ?? "";
      if (!value) continue;
      if (item.matches("h3, h4, .palm-age, dt, .palm-line-card-heading span"))
        heading(value, item.matches("h3") ? 12 : 11);
      else paragraph(value);
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor("#667085");
    pdf.text(`AURALIGN  ·  ${page} / ${pages}`, width - margin, height - 25, { align: "right" });
  }
  return new File([pdf.output("arraybuffer")], filename, { type: "application/pdf" });
}
