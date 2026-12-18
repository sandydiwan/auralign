import { z } from "zod";
import { AppError } from "../server/phase2/errors";
import { logApiUsage } from "../server/phase2/logging.server";
import { PALMISTRY_CLASSICAL_RULESET } from "./palmistry-rules.server";

const decadeStarts = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
const readingSchema = z
  .object({
    isValidPalm: z.boolean(),
    validationMessage: z.string(),
    archetype: z.object({ element: z.string(), description: z.string() }).strict(),
    lines: z.array(
      z.object({ name: z.string(), description: z.string(), traits: z.array(z.string()) }).strict(),
    ),
    mounts: z.array(
      z
        .object({
          name: z.string(),
          developmentLevel: z.string(),
          description: z.string(),
          notableSigns: z.array(z.string()),
        })
        .strict(),
    ),
    decadePredictions: z.array(
      z
        .object({
          ageStart: z.number(),
          ageLabel: z.string(),
          line: z.string(),
          prediction: z.string(),
          rulesMatched: z.array(z.string()),
        })
        .strict(),
    ),
    ageMilestones: z.array(
      z
        .object({
          age: z.number(),
          line: z.string(),
          feature: z.string(),
          interpretation: z.string(),
          guidance: z.string(),
        })
        .strict(),
    ),
    secondaryInsights: z.record(z.string(), z.string()),
    reading: z
      .object({
        headline: z.string().min(1),
        overview: z.string().min(1),
        loveAndBonds: z.string().min(1),
        mindAndCraft: z.string().min(1),
        vitalityAndPath: z.string().min(1),
      })
      .strict(),
  })
  .strict();
export type GeminiPalmReading = z.infer<typeof readingSchema>;

const str = { type: "string" } as const;
const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    isValidPalm: { type: "boolean" },
    validationMessage: str,
    archetype: {
      type: "object",
      additionalProperties: false,
      properties: { element: str, description: str },
      required: ["element", "description"],
    },
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { name: str, description: str, traits: { type: "array", items: str } },
        required: ["name", "description", "traits"],
      },
    },
    mounts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: str,
          developmentLevel: str,
          description: str,
          notableSigns: { type: "array", items: str },
        },
        required: ["name", "developmentLevel", "description", "notableSigns"],
      },
    },
    decadePredictions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          ageStart: { type: "integer" },
          ageLabel: str,
          line: str,
          prediction: str,
          rulesMatched: { type: "array", items: str },
        },
        required: ["ageStart", "ageLabel", "line", "prediction", "rulesMatched"],
      },
    },
    ageMilestones: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          age: { type: "integer" },
          line: str,
          feature: str,
          interpretation: str,
          guidance: str,
        },
        required: ["age", "line", "feature", "interpretation", "guidance"],
      },
    },
    secondaryInsights: {
      type: "object",
      additionalProperties: false,
      properties: {
        activePassiveHand: str,
        thumbAnalysis: str,
        relationshipLines: str,
        specialSigns: str,
      },
      required: ["activePassiveHand", "thumbAnalysis", "relationshipLines", "specialSigns"],
    },
    reading: {
      type: "object",
      additionalProperties: false,
      properties: {
        headline: str,
        overview: str,
        loveAndBonds: str,
        mindAndCraft: str,
        vitalityAndPath: str,
      },
      required: ["headline", "overview", "loveAndBonds", "mindAndCraft", "vitalityAndPath"],
    },
  },
  required: [
    "isValidPalm",
    "validationMessage",
    "archetype",
    "lines",
    "mounts",
    "decadePredictions",
    "ageMilestones",
    "secondaryInsights",
    "reading",
  ],
} as const;

type GeminiInteraction = {
  status?: string;
  output_text?: string;
  steps?: {
    type?: string;
    content?: { type?: string; text?: string; data?: string; mime_type?: string }[];
  }[];
  usage?: { total_input_tokens?: number; total_output_tokens?: number; total_tokens?: number };
  error?: { status?: string; message?: string };
};

/** Create a lightly corrected reference image; the original remains authoritative for analysis. */
export async function preparePalmImageWithNanoBanana(image: string) {
  const key = process.env["GEMINI_API_KEY"]?.trim();
  if (!key) return null;
  const model = "gemini-nano-banana-3";
  const started = Date.now();
  let response: Response | undefined;
  let result: GeminiInteraction | undefined;
  let failure: string | undefined;
  try {
    const [mimeType, data] = image.slice(5).split(";base64,");
    if (!mimeType || !data) return null;
    response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        store: false,
        input: [
          { type: "image", data, mime_type: mimeType },
          {
            type: "text",
            text: "Create a faithful reference copy of this palm photo with only very mild exposure and contrast correction. Preserve the exact framing, orientation, hand anatomy, skin texture, and every crease and line. Do not redraw, invent, remove, sharpen selectively, label, trace, or reinterpret any feature. Return only the edited image.",
          },
        ],
        response_format: { type: "image", mime_type: "image/jpeg" },
      }),
    });
    result = (await response.json().catch(() => undefined)) as GeminiInteraction | undefined;
    if (!response.ok) {
      console.warn("Palm Nano Banana preparation unavailable", { status: response.status });
      failure = `http_${response.status}`;
      return null;
    }
    const output = result?.steps?.filter((step) => step.type === "model_output").at(-1);
    const generated = output?.content?.find(
      (part) => part.type === "image" && part.data && part.mime_type === "image/jpeg",
    );
    if (result?.status !== "completed" || !generated?.data || generated.data.length > 14_000_000) {
      failure = "invalid_image_output";
      return null;
    }
    return `data:image/jpeg;base64,${generated.data}`;
  } catch (error) {
    failure = error instanceof Error ? error.name : "unknown";
    console.warn("Palm Nano Banana preparation unavailable", { errorCode: failure });
    return null;
  } finally {
    const usage = result?.usage;
    await logApiUsage({
      provider: "gemini",
      operation: "palm-image-preparation",
      model,
      requestId: response?.headers.get("x-request-id") ?? null,
      httpStatus: response?.status ?? null,
      status: failure ? "failure" : "success",
      errorCode: failure ?? null,
      durationMs: Date.now() - started,
      inputTokens: usage?.total_input_tokens ?? null,
      outputTokens: usage?.total_output_tokens ?? null,
    }).catch(() => console.warn("Palm image preparation usage logging unavailable"));
  }
}

export async function analyzePalmWithGemini(
  image: string,
  hand: "left" | "right",
  preparedImage?: string,
) {
  const key = process.env["GEMINI_API_KEY"]?.trim();
  if (!key)
    throw new AppError("internal_error", "Palm vision is unavailable for this environment.");
  const model = "gemini-3.5-flash-lite";
  const started = Date.now();
  let response: Response | undefined;
  let result: GeminiInteraction | undefined;
  let failure: string | undefined;
  try {
    const [mimeType, data] = image.slice(5).split(";base64,");
    if (!mimeType || !data) throw new AppError("validation_error", "The palm image is invalid.");
    response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction: [
          "You are Palma Lumina's master chiromancy vision analyst. Examine the photographed palm and return only the requested structured JSON.",
          "First verify that the original photo clearly shows one open human palm. If not, set isValidPalm false and give a brief, helpful retake instruction. The first image is always the original and the sole authority for evidence. A second image, if present, is an optional exposure-corrected reference only; ignore any feature that appears only in that image.",
          `The submitted hand is the ${hand} hand; do not infer dominance from the side. Assess visible palm and finger proportions for the Fire, Earth, Air, or Water hand archetype. For each clearly visible principal line (Heart, Head, Life, Fate, Sun/Apollo) and secondary line (Health or Marriage), describe its actual path, clarity, length, origin, ending, branches, breaks, or signs. Name only traits you can see. Assess the traditional mounts (Jupiter, Saturn, Apollo/Sun, Mercury, Venus, Luna/Moon, and Mars) as developed, balanced, or subtle, and note signs only when visible.`,
          "Interpret in two steps: identify a specific visible feature, then apply its matching classical rule to explain the traditional association. Keep each line description and every reading tied to those observed features. Do not invent evidence, combine conflicting rules as if certain, or treat the rulebook as a substitute for the photograph.",
          "Apply the Palma Lumina reading structure: synthesize the hand archetype and principal lines into an overview; cover emotional bonds, mind and craft, and vitality and direction; include thumb will/logic/flexibility, active/passive hand context, relationship/children-line symbolism, health-line symbolism, and notable signs when the image supports them. Keep wellness and relationship language gentle and non-diagnostic.",
          "Return exactly ten ordered age bands beginning at age 10: 10–19, 20–29, 30–39, 40–49, 50–59, 60–69, 70–79, 80–89, 90–99, and 100+. Use ageStart 10, 20, 30, 40, 50, 60, 70, 80, 90, 100. Use classical timing landmarks from the rulebook (including the Fate/Head crossing near 35 and Fate/Heart region around 50–55) only when they fit visible line geometry. Match each band to a visible line or mount, list the specific matched feature/rule, and phrase its theme as reflective possibility, never as a guaranteed event. Do not imply that the 100+ label predicts longevity. Add a specific-age milestone only when a recognizable feature supports its timing; do not invent ages or force a target count.",
          `Keep every reading reflective, non-deterministic, and grounded in visible signs. Do not infer the querent's age, diagnose health, promise outcomes, or predict lifespan. The photographed hand is the ${hand} hand.`,
          "Use the Palma Lumina classical rulebook below for traditional interpretations; the image remains the evidence:",
          PALMISTRY_CLASSICAL_RULESET,
        ].join("\n"),
        input: [
          {
            type: "text",
            text: "Return the full Palma Lumina reading: archetype; observed lines and mounts; secondary insights; an integrated overview, love and bonds, mind and craft, and vitality and path; ten ordered decade readings from ages 10–19 through 100+; and only specifically supported age milestones. Do not include reflection prompts or general guidance. Match every interpretation and rulesMatched entry to visible palm evidence and the classical rulebook.",
          },
          { type: "image", data, mime_type: mimeType },
          ...(preparedImage
            ? [{ type: "image" as const, data: preparedImage.slice(23), mime_type: "image/jpeg" }]
            : []),
        ],
        response_format: { type: "text", mime_type: "application/json", schema },
        generation_config: { max_output_tokens: 9000, thinking_level: "minimal" },
      }),
    });
    result = (await response.json().catch(() => undefined)) as GeminiInteraction | undefined;
    if (!response.ok) {
      console.error("Palm Gemini request rejected", {
        status: response.status,
        providerCode:
          result?.error?.status ?? (result?.error as { code?: string } | undefined)?.code,
        providerMessage: result?.error?.message?.slice(0, 400),
      });
      if (response.status === 429)
        throw new AppError("rate_limited", "Palm vision is busy. Try again shortly.");
      throw new AppError(
        "internal_error",
        "Palm vision is temporarily unavailable. Try again shortly.",
      );
    }
    const output = result?.steps?.filter((step) => step.type === "model_output").at(-1);
    const stepText = output?.content
      ?.filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join("");
    const raw = result?.output_text?.trim() || stepText?.trim();
    if (!raw || result?.status !== "completed") {
      console.error("Palm Gemini interaction incomplete", {
        status: result?.status ?? "missing",
        hasOutputText: Boolean(result?.output_text),
        stepTypes: result?.steps?.map((step) => step.type ?? "unknown") ?? [],
        outputContentTypes: output?.content?.map((part) => part.type ?? "unknown") ?? [],
        outputCharacters: raw?.length ?? 0,
      });
      throw new AppError(
        "internal_error",
        "Gemini returned an incomplete palm reading. Try again shortly.",
      );
    }
    let reading: GeminiPalmReading;
    try {
      reading = readingSchema.parse(JSON.parse(raw));
    } catch {
      throw new AppError(
        "internal_error",
        "Gemini returned an invalid palm reading. Try again shortly.",
      );
    }
    if (!reading.isValidPalm)
      throw new AppError(
        "validation_error",
        reading.validationMessage || "Choose a clear photo showing one open palm.",
      );
    const decades = [...reading.decadePredictions].sort((a, b) => a.ageStart - b.ageStart);
    if (
      decades.length !== decadeStarts.length ||
      decades.some((item, index) => item.ageStart !== decadeStarts[index])
    )
      throw new AppError(
        "internal_error",
        "Gemini returned an incomplete age timeline. Try again shortly.",
      );
    reading.decadePredictions = decades.map((item, index) => ({
      ...item,
      ageLabel: index === 9 ? "100+" : `${item.ageStart}-${decadeStarts[index + 1]! - 1}`,
    }));
    return reading;
  } catch (error) {
    failure =
      error instanceof AppError ? error.code : error instanceof Error ? error.name : "unknown";
    if (error instanceof Error && error.name === "TimeoutError")
      throw new AppError("internal_error", "Palm vision took too long. Try again shortly.");
    throw error;
  } finally {
    const usage = result?.usage;
    if (usage?.total_tokens !== undefined)
      console.info("Palm vision token usage", { totalTokens: usage.total_tokens });
    await logApiUsage({
      provider: "gemini",
      operation: "palm-reading",
      model,
      requestId: response?.headers.get("x-request-id") ?? null,
      httpStatus: response?.status ?? null,
      status: failure ? "failure" : "success",
      errorCode: failure ?? null,
      durationMs: Date.now() - started,
      inputTokens: usage?.total_input_tokens ?? null,
      outputTokens: usage?.total_output_tokens ?? null,
    }).catch(() => console.warn("Palm vision usage logging unavailable"));
  }
}
