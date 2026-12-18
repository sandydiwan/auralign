import { z } from "zod";
import type { Database, Json } from "../../integrations/supabase/types";
import { getAstrologyProviderConfig } from "../astrology/provider-config.server";
import { dashaEndpoint, dashaLevels } from "./dashas";
import { dailyPrediction } from "./prediction";

type Prompt = Database["public"]["Tables"]["ai_prompt_templates"]["Row"];
const settings = z
  .object({
    max_completion_tokens: z.number().int().min(2000).max(12000).default(8000),
    reasoning_effort: z.enum(["minimal", "low", "medium", "high"]).default("low"),
  })
  .strict();
const tokens = z.number().int().nonnegative();
const usage = z.object({ prompt_tokens: tokens, completion_tokens: tokens, total_tokens: tokens });
const completion = z.object({
  model: z.string().trim().min(1),
  choices: z
    .array(
      z.object({
        finish_reason: z.literal("stop"),
        message: z.object({ content: z.string(), refusal: z.null().optional() }),
      }),
    )
    .length(1),
});

export type ProviderUsage = {
  httpStatus?: number;
  requestId?: string | null;
  model?: string;
  usage?: z.infer<typeof usage>;
};
export type Observe = (value: ProviderUsage) => void;

export function prepareDailyPrompt(prompt: Prompt | null) {
  if (
    !prompt?.is_active ||
    !prompt.published_at ||
    !prompt.system_prompt.trim() ||
    !prompt.model.trim()
  )
    throw new Error("Invalid daily prompt.");
  const template = prompt.user_prompt_template.split("{{daily_astrology_json}}");
  const schema = z
    .object({
      type: z.literal("object"),
      additionalProperties: z.literal(false),
      required: z.array(z.string()),
      properties: z.object({
        daily_overview: z.object({ type: z.literal("string") }).passthrough(),
        priorities: z.object({ type: z.literal("array") }).passthrough(),
      }),
    })
    .passthrough()
    .parse(prompt.output_schema);
  if (
    template.length !== 2 ||
    schema.required.length !== 2 ||
    !["daily_overview", "priorities"].every((field) => schema.required.includes(field))
  )
    throw new Error("Invalid daily prompt.");
  return {
    version: prompt.version,
    model: prompt.model,
    system: prompt.system_prompt,
    schema: prompt.output_schema,
    template,
    settings: settings.parse(prompt.model_settings),
  };
}

export async function fetchRunningDashas(
  payload: ReturnType<typeof import("./dashas").dashaRequest>,
  observe: Observe,
): Promise<Json> {
  const { base, key } = getAstrologyProviderConfig();
  const body = JSON.stringify(payload);
  if (
    process.env["NODE_ENV"] === "development" &&
    process.env["SUPABASE_URL"] === "http://127.0.0.1:54321" &&
    process.env["TODAY_LOG_DASHA_REQUEST"] === "true"
  ) {
    console.info(`[Today] POST ${dashaEndpoint} ${body}`);
  }
  const result = await fetch(base + dashaEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": key },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  observe({ httpStatus: result.status, requestId: result.headers.get("x-request-id") });
  if (!result.ok) throw new Error("Dasha request failed.");
  return result.json();
}

export function dailyOpenAiConfig() {
  const key = process.env["PALM_VISION_API_KEY"]?.trim();
  if (!key) throw new Error("Daily prediction provider is unavailable.");
  return { key, project: process.env["PALM_VISION_PROJECT_ID"]?.trim() };
}

export async function generateDailyPrediction(
  prompt: ReturnType<typeof prepareDailyPrompt>,
  input: Json,
  { key, project }: ReturnType<typeof dailyOpenAiConfig>,
  observe: Observe,
) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(project ? { "OpenAI-Project": project } : {}),
    },
    body: JSON.stringify({
      model: prompt.model,
      store: false,
      ...prompt.settings,
      response_format: {
        type: "json_schema",
        json_schema: { name: "daily_prediction", strict: true, schema: prompt.schema },
      },
      messages: [
        { role: "system", content: prompt.system },
        {
          role: "user",
          content:
            prompt.template.join(JSON.stringify(input)) +
            `\n\nUse this Dasha order from broadest to most specific when interpreting or mentioning the periods: ${dashaLevels.join(" → ")}.` +
            "\nUse natal for the stored natal placements. Each row supplies planet, house, sign, and retrograde (Y or N). Use current.day_lord for the user's local weekday. Use moon_transit.sign as the latest Lahiri sidereal Moon sign snapshot alongside the natal placements and Dashas. Do not infer exact degrees, aspects, or ingress timing from the transit snapshot.",
        },
      ],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  observe({ httpStatus: response.status, requestId: response.headers.get("x-request-id") });
  if (!response.ok) return { status: "openai_failed" } as const;
  const data = await response.json().catch(() => null);
  const metrics = usage.safeParse(data?.usage);
  const actualModel = z.string().trim().min(1).safeParse(data?.model);
  observe({
    ...(actualModel.success ? { model: actualModel.data } : {}),
    ...(metrics.success ? { usage: metrics.data } : {}),
  });
  try {
    const parsed = completion.parse(data);
    return {
      status: "completed",
      prediction: dailyPrediction.parse(JSON.parse(parsed.choices[0]!.message.content)),
      model: parsed.model,
    } as const;
  } catch {
    return { status: "invalid_output" } as const;
  }
}
