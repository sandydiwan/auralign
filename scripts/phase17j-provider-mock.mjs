import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const directory = join(tmpdir(), "auralign-phase17j-disposable");
const control = join(directory, "browser-fixture-mode.txt");
const journal = join(directory, "mock-vision-requests.txt");
if (
  process.env.NODE_ENV !== "development" ||
  process.env.AURALIGN_PHASE17J_DISPOSABLE !== "auralign_phase17j_disposable" ||
  process.env.SUPABASE_URL !== "http://127.0.0.1:55421" ||
  process.env.PALM_VISION_API_KEY !== "synthetic-phase17j-provider" ||
  process.env.AURALIGN_PHASE17J_MODE_FILE !== control ||
  process.env.AURALIGN_PHASE17J_JOURNAL_FILE !== journal
) {
  throw Error("Provider fixture requires the verified Phase 17J disposable development launcher");
}
const fixture = JSON.parse(
  readFileSync(new URL("../docs/reports/phase17i-storage-example.json", import.meta.url), "utf8"),
);
const selected = fixture.internal.assessment;
const original = globalThis.fetch;
export const mode = () => readFileSync(control, "utf8").trim();
const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = (duration) =>
  nativeTimeout(duration === 90_000 && mode() === "timeout" ? 300 : duration);

globalThis.fetch = async function phase17jFetch(input, init) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const behavior = mode();
  if (url.href === "https://api.openai.com/v1/chat/completions") {
    if (new Headers(init?.headers).get("authorization") !== "Bearer synthetic-phase17j-provider")
      throw Error("Unexpected credential in provider fixture");
    appendFileSync(journal, behavior + "\n");
    if (behavior === "race") await delay(500);
    if (behavior === "rate") return reply({}, 429);
    if (behavior === "refusal")
      return reply({
        choices: [{ finish_reason: "stop", message: { refusal: "Synthetic refusal" } }],
      });
    if (behavior === "invalid-response")
      return reply({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] });
    if (behavior === "timeout") {
      const signal = init?.signal;
      return new Promise((_, reject) => {
        if (!signal || signal.aborted)
          return reject(new DOMException("Fixture timeout", "TimeoutError"));
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    const assessment = {
      ...selected,
      image_quality:
        behavior === "visibility"
          ? { ...selected.image_quality, status: "insufficient_visibility" }
          : selected.image_quality,
      region_coverage:
        behavior === "partial"
          ? selected.region_coverage.map((region) =>
              region.region === "heart"
                ? {
                    ...region,
                    visibility: "not_visible",
                    assessment: "unassessed",
                    limitations: ["Outside the synthetic crop"],
                  }
                : region.region === "life"
                  ? {
                      ...region,
                      visibility: "partially_visible",
                      assessment: "partially_assessed",
                      limitations: ["Synthetic partial crop"],
                    }
                  : region,
            )
          : selected.region_coverage,
      observations: selected.observations
        .filter((row) => behavior !== "single" || row.feature_code === "v5.head.straight")
        .filter(
          (row) =>
            behavior !== "moderate" ||
            ["v5.head.straight", "v5.fingertips.square"].includes(row.feature_code),
        )
        .map(({ id: _id, feature_id: _feature, feature_name: _name, region: _region, ...row }) =>
          behavior === "ineligible"
            ? { ...row, confidence: 0.7 }
            : behavior === "moderate" && row.feature_code === "v5.fingertips.square"
              ? { ...row, feature_code: "v5.fingertips.pointed" }
              : row,
        ),
    };
    return reply({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(assessment) } }],
    });
  }
  if (!["http://127.0.0.1:55421", "http://127.0.0.1:55429"].includes(url.origin))
    throw Error("Outbound fetch blocked in the disposable application fixture");
  if (url.pathname === "/rest/v1/rpc/complete_palm_scan_v5") {
    if (behavior === "before-commit") return reply({ code: "PZ006" }, 400);
    if (behavior === "unresolved") throw Error("Synthetic connection failure");
    if (behavior === "lost-response") {
      const result = await original(input, init);
      if (!result.ok) return result;
      await result.arrayBuffer();
      throw Error("Synthetic response loss after actual HTTP commit");
    }
  }
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  for (const value of headers.values())
    if (/https?:\/\/[^ ]*supabase\.co/i.test(value))
      throw Error("Hosted endpoint reference blocked in the disposable server");
  return original(input, init);
};

Object.defineProperty(globalThis, Symbol.for("auralign.phase17j.provider-fixture"), {
  value: true,
});
