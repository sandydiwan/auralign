import type { Json } from "../../integrations/supabase/types";
import {
  readApplicationCredential,
  hashApplicationCredential,
  validateApplicationSession,
} from "./session.server";
import { callPhase2Function, phase2DatabaseConfig } from "./database.server";
import { AppError } from "./errors";
import type { VerifiedIdentity } from "./identity.server";
import { supabaseAdmin } from "../../integrations/supabase/client.server";

async function currentSessionHash(identity: VerifiedIdentity | null) {
  await validateApplicationSession(identity?.userId ?? null, identity?.authSessionId ?? null);
  const credential = readApplicationCredential();
  if (!credential)
    throw new AppError("expired_session", "Your application session has expired. Start again.");
  return hashApplicationCredential(credential);
}

export function getValidatedApplicationSessionHash(identity: VerifiedIdentity | null) {
  return currentSessionHash(identity);
}

export async function saveTemporaryPalmAnalysis(
  identity: VerifiedIdentity | null,
  analysis: Json,
  analysisHash: string,
) {
  const sessionHash = await currentSessionHash(identity);
  const envelope = analysis as Record<string, unknown>;
  const presentation = envelope["presentation"];
  const payloadSize = new TextEncoder().encode(JSON.stringify(analysis)).byteLength;
  const validation = {
    sessionHashValid: /^[0-9a-f]{64}$/.test(sessionHash),
    analysisHashValid: /^[0-9a-f]{64}$/.test(analysisHash),
    analysisIsObject: typeof analysis === "object" && analysis !== null && !Array.isArray(analysis),
    engineVersionValid: envelope["engineVersion"] === "gemini-palm-v1",
    presentationIsObject:
      typeof presentation === "object" && presentation !== null && !Array.isArray(presentation),
    payloadBytes: payloadSize,
    payloadWithinLimit: payloadSize <= 300_000,
  };
  console.info("Palm result persistence preflight", validation);
  if (Object.values(validation).some((value) => value === false)) {
    console.error("Palm result persistence preflight rejected payload", validation);
    throw new AppError("internal_error", "The palm reading could not be saved. Please try again.");
  }
  const id = await callPhase2Function<string>("save_temporary_palm_analysis", {
    p_session_token_hash: sessionHash,
    p_analysis_hash: analysisHash,
    p_analysis: analysis,
  });
  return { id, analysisHash };
}

export async function getTemporaryPalmAnalysis(
  identity: VerifiedIdentity | null,
  id: string,
  analysisHash: string,
) {
  const sessionHash = await currentSessionHash(identity);
  return callPhase2Function<Json>("get_temporary_palm_analysis", {
    p_session_token_hash: sessionHash,
    p_analysis_id: id,
    p_analysis_hash: analysisHash,
  });
}

export async function persistPalmAnalysisForAccount(
  identity: VerifiedIdentity,
  sourceTemporaryAnalysisId: string,
  analysis: Json,
) {
  phase2DatabaseConfig();
  const envelope = analysis as Record<string, unknown>;
  const presentation = envelope["presentation"] as Json | undefined;
  const handSide = envelope["handSide"];
  const engineVersion = envelope["engineVersion"];
  if (
    !presentation ||
    (handSide !== "left" && handSide !== "right") ||
    engineVersion !== "gemini-palm-v1"
  )
    throw new AppError("validation_error", "The palm reading cannot be saved to this account.");
  const { error } = await supabaseAdmin
    .from("palm_scan_results")
    .upsert(
      {
        user_id: identity.userId,
        source_temporary_analysis_id: sourceTemporaryAnalysisId,
        hand_side: handSide,
        engine_version: engineVersion,
        result: presentation,
      },
      { onConflict: "source_temporary_analysis_id", ignoreDuplicates: true },
    )
    .abortSignal(AbortSignal.timeout(10_000));
  if (error) throw new AppError("internal_error", "The palm reading could not be saved to your account.");
}

export async function getLatestPermanentPalmAnalysis(userId: string) {
  phase2DatabaseConfig();
  const { data, error } = await supabaseAdmin
    .from("palm_scan_results")
    .select("engine_version,hand_side,result,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .abortSignal(AbortSignal.timeout(10_000))
    .maybeSingle();
  if (error) throw new AppError("internal_error", "Your saved palm reading could not be loaded.");
  if (!data) return null;
  return {
    engineVersion: data.engine_version,
    handSide: data.hand_side,
    presentation: data.result,
  } as Json;
}
