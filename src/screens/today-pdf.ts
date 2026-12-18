import { jsPDF } from "jspdf";
import type { DailyPrediction } from "../server/today/prediction";

export function createTodayPdf(date: string, dateLabel: string, prediction: DailyPrediction) {
  const title = "AURALIGN Daily Prediction";
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  pdf.setProperties({ title });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 44;
  let y = margin;

  function reserve(points: number) {
    if (y + points <= height - margin) return;
    pdf.addPage();
    y = margin;
  }

  function heading(value: string, size: number) {
    pdf.setFont("helvetica", "bold").setFontSize(size).setTextColor("#805A0E");
    const lines: string[] = pdf.splitTextToSize(value, width - 2 * margin);
    reserve(lines.length * (size + 4) + 25);
    for (const line of lines) {
      pdf.text(line, margin, y);
      y += size + 4;
    }
    y += 5;
  }

  function paragraph(value: string) {
    pdf.setFont("helvetica", "normal").setFontSize(11).setTextColor("#233147");
    const lines: string[] = pdf.splitTextToSize(value, width - 2 * margin);
    for (const line of lines) {
      reserve(15);
      pdf.text(line, margin, y);
      y += 15;
    }
    y += 8;
  }

  heading(title, 22);
  paragraph(dateLabel);
  heading("Daily overview", 14);
  paragraph(prediction.daily_overview);
  for (const [index, priority] of prediction.priorities.entries()) {
    const area = priority.life_area[0]!.toUpperCase() + priority.life_area.slice(1);
    heading(`Priority ${index + 1} · ${area}`, 14);
    paragraph(priority.action);
    paragraph(`Why today · ${priority.why_today}`);
    heading(`Deeper reading · ${priority.reading_headline}`, 12);
    const [firstParagraph, secondParagraph] = priority.deeper_reading;
    paragraph(firstParagraph);
    paragraph(secondParagraph);
    y += 6;
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor("#667085");
    pdf.text(`AURALIGN  ·  ${page} / ${pages}`, width - margin, height - 25, { align: "right" });
  }

  return new File([pdf.output("arraybuffer")], `Auralign-Daily-Prediction-${date}.pdf`, {
    type: "application/pdf",
  });
}
