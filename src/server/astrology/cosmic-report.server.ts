import { z } from "zod";
import type { Database } from "../../integrations/supabase/types";
import { required } from "./planets.server";
import type { normalizePlanetsResponse } from "./planets.server";

type Prompt = Database["public"]["Tables"]["ai_prompt_templates"]["Row"];
const text = z.string().trim().min(1).max(6000);
const item = z.object({ title: text.max(150), description: text }).strict();
const planetFields = Object.fromEntries(required.slice(1).map((name) => [name.toLowerCase(), text.max(1200)]));
const sharedPersonalityFields = {
  core_personality: text,
  love_and_relationships: text,
  natural_strengths: z.array(item).length(3),
  growth_opportunities: z.array(item).length(3),
  closing_reflection: text,
};
export const cosmicReportSchema = z.object({
  planetary_interpretations: z.object(planetFields).strict(),
  plain_language: z.object({ personality_phrase: text.max(200), personality_summary: text }).strict(),
  personality_report: z.union([
    z.object({
      ...sharedPersonalityFields,
      identity_and_self_expression: text,
      money_career_and_ambition: text,
      values_causes_and_culture: text,
    }).strict(),
    z.object({
      ...sharedPersonalityFields,
      emotional_world: text,
      mind_and_communication: text,
      career_and_ambition: text,
      life_direction: text,
    }).strict(),
  ]),
}).strict();

const modelSettingsSchema = z.object({
  max_completion_tokens: z.number().int().min(2000).max(12000).default(8000),
  reasoning_effort: z.enum(["minimal", "low", "medium", "high"]).default("low"),
}).strict();

export async function generateCosmicReport(prompt: Prompt, placements: ReturnType<typeof normalizePlanetsResponse>) {
  const key = process.env["PALM_VISION_API_KEY"]?.trim();
  const project = process.env["PALM_VISION_PROJECT_ID"]?.trim();
  const schema = prompt.output_schema;
  const template = prompt.user_prompt_template.split("{{natal_chart_json}}");
  if (!key || !prompt.is_active || !prompt.published_at || !prompt.system_prompt.trim() ||
      !schema || typeof schema !== "object" || Array.isArray(schema) || schema["type"] !== "object" ||
      !prompt.model.trim() || template.length !== 2) throw new Error("Cosmic prompt unavailable.");
  const settings = modelSettingsSchema.parse(prompt.model_settings);
  const chart = {
    system: "vedic_sidereal", ayanamsha: "lahiri", birth_time_known: true,
    placements: placements.filter(({ name }) => (required as readonly string[]).includes(name)),
  };
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(project ? {"OpenAI-Project": project} : {}) },
    body: JSON.stringify({
      model: prompt.model, store: false, ...settings,
      response_format: { type: "json_schema", json_schema: { name: "cosmic_report", strict: true, schema } },
      messages: [
        { role: "system", content: prompt.system_prompt },
        { role: "user", content: template.join(JSON.stringify(chart)) },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
    redirect: "error",
  });
  if (!response.ok) {
    console.warn("Cosmic interpretation request failed", {
      model: prompt.model,
      status: response.status,
      requestId: response.headers.get("x-request-id"),
    });
    throw new Error("Cosmic interpretation request failed.");
  }
  const completion = z.object({
    model: z.string().min(1),
    choices: z.array(z.object({
      finish_reason: z.literal("stop"),
      message: z.object({ content: z.string(), refusal: z.null().optional() }),
    })).length(1),
    usage: z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative() }).optional(),
  }).parse(await response.json());
  return {
    report: cosmicReportSchema.parse(JSON.parse(completion.choices[0]!.message.content)),
    model: completion.model,
    usage: completion.usage,
    requestId: response.headers.get("x-request-id"),
  };
}
