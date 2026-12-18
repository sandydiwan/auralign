import { afterEach, expect, it, vi } from "vitest";
import type { Database } from "../../integrations/supabase/types";
import { generateDailyPrediction, prepareDailyPrompt } from "./providers.server";

type Prompt = Database["public"]["Tables"]["ai_prompt_templates"]["Row"];
const prompt: Prompt = {
  id: "fixture",
  prompt_code: "daily_prediction",
  version: 1,
  created_at: "2026-11-27",
  is_active: true,
  published_at: "2026-11-27",
  model: "configured-luna-model",
  model_settings: {},
  system_prompt: "Stored system instructions.",
  user_prompt_template: "Analyze {{daily_astrology_json}}.",
  output_schema: {
    type: "object",
    additionalProperties: false,
    required: ["daily_overview", "priorities"],
    properties: { daily_overview: { type: "string" }, priorities: { type: "array" } },
  },
};

afterEach(() => vi.unstubAllGlobals());

it("rejects a missing prompt or the wrong placeholder before a request can be sent", () => {
  expect(() => prepareDailyPrompt(null)).toThrow();
  expect(() =>
    prepareDailyPrompt({ ...prompt, user_prompt_template: "{{natal_chart_json}}" }),
  ).toThrow();
});

it("makes one request using the stored model, schema and template, and validates the result", async () => {
  const first = {
    life_area: "career",
    action: "Start small",
    why_today: "Plan steadily",
    reading_headline: "Build momentum",
    deeper_reading: ["First paragraph", "Second paragraph"],
  };
  const result = {
    daily_overview: "Today’s focus",
    priorities: [first, { ...first, life_area: "education" }],
  };
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json(
      {
        model: "provider-reported-model",
        usage: { prompt_tokens: 7, completion_tokens: 9, total_tokens: 16 },
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }],
      },
      { headers: { "x-request-id": "req-test" } },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  const observe = vi.fn();
  const input = { dasha: { maha_dasa: "Jupiter" } };
  await expect(
    generateDailyPrediction(
      prepareDailyPrompt(prompt),
      input,
      { key: "test", project: undefined },
      observe,
    ),
  ).resolves.toEqual({ status: "completed", prediction: result, model: "provider-reported-model" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const body = JSON.parse(fetchMock.mock.calls[0]?.[1].body);
  expect(body.model).toBe(prompt.model);
  expect(body.messages[1].content).toContain(`Analyze ${JSON.stringify(input)}.`);
  expect(body.messages[1].content).toContain(
    "maha_dasa → antar_dasa → pratyantar_dasa → sookshma_antar_dasa → praana_antar_dasa",
  );
  expect(body.response_format.json_schema.schema).toEqual(prompt.output_schema);
  expect(observe).toHaveBeenCalledWith(expect.objectContaining({ requestId: "req-test" }));
  expect(observe).toHaveBeenCalledWith(
    expect.objectContaining({
      usage: { prompt_tokens: 7, completion_tokens: 9, total_tokens: 16 },
    }),
  );
});
