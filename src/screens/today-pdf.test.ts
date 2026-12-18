import { inflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { createTodayPdf } from "./today-pdf";
import type { DailyPrediction } from "../server/today/prediction";

it("exports both deeper reading paragraphs for every priority across page breaks", async () => {
  const areas = ["career", "health", "education"] as const;
  const prediction: DailyPrediction = {
    daily_overview: "Daily overview text.",
    priorities: areas.map((area) => ({
      life_area: area,
      action: "Take one practical step.",
      why_today: "Use the time available.",
      reading_headline: `Focus on ${area}`,
      deeper_reading: [
        `${area} first paragraph. ${"Build on a small success. ".repeat(55)}${area}-first-ending.`,
        `${area} second paragraph. ${"Review what you learned. ".repeat(55)}${area}-second-ending.`,
      ],
    })),
  };
  const file = createTodayPdf("2026-11-27", "Friday · 27 November", prediction);
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
  const pdf = Buffer.from(bytes).toString("latin1");
  const pageStreams = Array.from(
    pdf.matchAll(/\/Filter \/FlateDecode[^>]*>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g),
    ([, stream]) => inflateSync(Buffer.from(stream!, "latin1")).toString("latin1"),
  );
  expect(pageStreams.length).toBeGreaterThan(1);
  const text = pageStreams.join("\n");
  for (const area of areas) {
    expect(text).toContain(`Deeper reading · Focus on ${area}`);
    expect(text).toContain(`${area} first paragraph.`);
    expect(text).toContain(`${area}-first-ending.`);
    expect(text).toContain(`${area} second paragraph.`);
    expect(text).toContain(`${area}-second-ending.`);
  }
});
