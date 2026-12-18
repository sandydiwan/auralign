import { createServerFn } from "@tanstack/react-start";
import { optionalSupabaseIdentity } from "../integrations/supabase/auth-middleware";
import { AppError } from "../server/phase2/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function palmSubmission<T>(submit: () => Promise<T>) {
  try {
    return { ok: true as const, data: await submit() };
  } catch (error) {
    if (error instanceof AppError) {
      return {
        ok: false as const,
        code: error.code,
        ...(["validation_error", "internal_error"].includes(error.code)
          ? { message: error.message }
          : {}),
      };
    }
    console.error("Palm submission failed", {
      type: error instanceof Error ? error.name : "unknown",
      stack: error instanceof Error ? error.stack?.split("\n").slice(0, 5).join("\n") : undefined,
    });
    return { ok: false as const, code: "internal_error" as const };
  }
}

function validatePalm(input: unknown) {
  if (!input || typeof input !== "object")
    throw new AppError("validation_error", "Select a palm photo and confirm consent.");
  const x = input as {
    image?: unknown;
    hand?: unknown;
    consent?: unknown;
  };
  if (
    x.consent !== true ||
    (x.hand !== "left" && x.hand !== "right") ||
    typeof x.image !== "string" ||
    x.image.length > 14_000_000 ||
    !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(x.image)
  )
    throw new AppError(
      "validation_error",
      "Select a valid palm photo and confirm the required consent.",
    );
  return {
    image: x.image,
    hand: x.hand as "left" | "right",
    consent: true as const,
  };
}

export const submitPalm = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .validator(validatePalm)
  .handler(({ context, data }) =>
    palmSubmission(async () => {
      const { getValidatedApplicationSessionHash } =
        await import("../server/phase2/temporary-palm.server");
      const { analyzePalm } = await import("./workflow.server");
      const sessionHash = await getValidatedApplicationSessionHash(context.identity);
      const result = await analyzePalm(data, sessionHash, context.identity);
      return { id: result.id, analysisHash: result.analysisHash };
    }),
  );

export const startGuestPalmSession = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .handler(({ context }) =>
    palmSubmission(async () => {
      if (context.identity) throw new AppError("conflict", "Use the signed-in scan.");
      const { ensureAnonymousApplicationSession } = await import("../server/phase2/session.server");
      await ensureAnonymousApplicationSession();
    }),
  );

export const submitGuestPalm = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .validator(validatePalm)
  .handler(({ context, data }) =>
    palmSubmission(async () => {
      if (context.identity) throw new AppError("conflict", "Use the signed-in scan.");
      const { getValidatedApplicationSessionHash } =
        await import("../server/phase2/temporary-palm.server");
      const sessionHash = await getValidatedApplicationSessionHash(null);
      const { analyzePalm } = await import("./workflow.server");
      const result = await analyzePalm(data, sessionHash, null);
      return { id: result.id, analysisHash: result.analysisHash };
    }),
  );

export const getTemporaryPalm = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .validator((input: unknown) => {
    const x = input as { id?: unknown; analysisHash?: unknown } | null;
    if (
      !x ||
      typeof x.id !== "string" ||
      !UUID.test(x.id) ||
      typeof x.analysisHash !== "string" ||
      !/^[0-9a-f]{64}$/.test(x.analysisHash)
    ) {
      throw new AppError("validation_error", "Temporary analysis is unavailable.");
    }
    return { id: x.id, analysisHash: x.analysisHash };
  })
  .handler(async ({ context, data }) => {
    const { getTemporaryPalmAnalysis } = await import("../server/phase2/temporary-palm.server");
    try {
      const snapshot = await getTemporaryPalmAnalysis(context.identity, data.id, data.analysisHash);
      return snapshot as import("../integrations/supabase/types").Json;
    } catch (error) {
      if (
        error instanceof AppError &&
        ["not_found", "expired_session", "forbidden"].includes(error.code)
      )
        return { expired: true as const };
      throw error;
    }
  });

export const getLatestPalmAnalysis = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .handler(async ({ context }) => {
    if (!context.identity) return null;
    const { getLatestPermanentPalmAnalysis } =
      await import("../server/phase2/temporary-palm.server");
    return getLatestPermanentPalmAnalysis(context.identity.userId);
  });
