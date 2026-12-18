import type { Json } from "../integrations/supabase/types";
import {
  analyzePalmWithGemini,
  preparePalmImageWithNanoBanana,
  type GeminiPalmReading,
} from "./gemini-reading.server";
import { validateAndNormalizePalmImage } from "./image-validation.server";
import { AppError } from "../server/phase2/errors";
import {
  persistPalmAnalysisForAccount,
  saveTemporaryPalmAnalysis,
} from "../server/phase2/temporary-palm.server";

export type PalmInput = {
  image: string;
  hand: "left" | "right";
  consent: true;
};

export function palmPresentation(reading: GeminiPalmReading) {
  return {
    headline: reading.reading.headline,
    summary: reading.reading.overview,
    reading: reading.reading,
    lines: reading.lines,
    mounts: reading.mounts,
    archetype: reading.archetype,
    ageMilestones: reading.ageMilestones,
    decadePredictions: reading.decadePredictions,
    secondaryInsights: reading.secondaryInsights,
    limitations: [],
  };
}

export async function analyzePalm(
  data: PalmInput,
  sessionHash: string,
  identity: import("../server/phase2/identity.server").VerifiedIdentity | null,
) {
  const started = Date.now();
  console.info("Palm pipeline stage", { stage: "prepare-image-start" });
  const image = await validateAndNormalizePalmImage(data.image);
  console.info("Palm pipeline stage", { stage: "prepare-image", durationMs: Date.now() - started });
  let preparedImage: string | undefined;
  const prepared = await preparePalmImageWithNanoBanana(image);
  if (prepared) {
    try {
      preparedImage = await validateAndNormalizePalmImage(prepared);
    } catch {
      console.warn("Palm Nano Banana image rejected; using original photo only");
    }
  }
  const reading = await analyzePalmWithGemini(image, data.hand, preparedImage);
  const presentation = palmPresentation(reading);
  const analysisHash = await crypto.subtle
    .digest(
      "SHA-256",
      new TextEncoder().encode(`${Date.now()}:${crypto.randomUUID()}:${sessionHash}`),
    )
    .then((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    );
  const envelope = {
    engineVersion: "gemini-palm-v1",
    handSide: data.hand,
    presentation,
  } as unknown as Json;
  const saved = await saveTemporaryPalmAnalysis(
    identity,
    envelope,
    analysisHash,
  );
  if (identity) await persistPalmAnalysisForAccount(identity, saved.id, envelope);
  return { id: saved.id, analysisHash: saved.analysisHash };
}
