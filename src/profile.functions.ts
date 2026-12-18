import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  requireSupabaseAuth,
  requireSupabaseIdentity,
} from "./integrations/supabase/auth-middleware";

export const getPersonalDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseIdentity])
  .handler(async ({ context }) => {
    const { ensureAuthenticatedApplicationSession } =
      await import("./server/phase2/session.server");
    const { loadPersonalDetails, loadCurrentPackage } =
      await import("./server/phase2/profile.server");
    await ensureAuthenticatedApplicationSession(
      context.userId,
      context.authSessionId,
      context.displayName,
    );
    const [details, currentPackage] = await Promise.all([
      loadPersonalDetails(context.userId),
      loadCurrentPackage(context.userId).catch(() => undefined),
    ]);
    return {
      ...details,
      name: details.name || context.displayName || null,
      provider: context.provider ?? null,
      currentPackage,
    };
  });

export const getPalmScanStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseIdentity])
  .handler(async ({ context }) => {
    const { ensureAuthenticatedApplicationSession } =
      await import("./server/phase2/session.server");
    const { loadLatestPalmScan } = await import("./server/phase2/profile.server");
    await ensureAuthenticatedApplicationSession(
      context.userId,
      context.authSessionId,
      context.displayName,
    );
    const result = await loadLatestPalmScan(context.userId);
    return result ? { completed: true as const } : { completed: false as const };
  });

const cancellationInput = z
  .object({
    subscriptionId: z.string().uuid(),
    reason: z
      .enum([
        "Too expensive",
        "Not using it enough",
        "Missing features I need",
        "Found another app",
        "Just taking a break",
      ])
      .nullable(),
    feedback: z.string().trim().max(1000),
  })
  .strict();

export const cancelCurrentPackage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { subscriptionId: string; reason: string | null; feedback: string }) =>
    cancellationInput.parse(input),
  )
  .handler(async ({ context, data }) => {
    const { schedulePackageCancellation } = await import("./server/phase2/profile.server");
    return schedulePackageCancellation(context.userId, data.subscriptionId, data);
  });
