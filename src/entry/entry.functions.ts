import { createServerFn } from "@tanstack/react-start";
import {
  getVerifiedIdentity,
  optionalSupabaseIdentity,
} from "../integrations/supabase/auth-middleware";
import { AppError } from "../lib/app-error";
import type { EntryResolution } from "./decision";

export const hasNavigationPackage = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .handler(async ({ context }) => {
    if (!context.identity) return false;
    const { phase2 } = await import("../server/phase2/operations.server");
    const [entitlement] = await phase2.checkEntitlement(context.identity.userId);
    return entitlement?.eligible === true && Boolean(entitlement.subscription_id);
  });

export const getEntryDestination = createServerFn({ method: "POST" })
  .validator((input: "today" | undefined) => (input === "today" ? ("today" as const) : undefined))
  .handler(async ({ data }): Promise<EntryResolution> => {
    let identity;
    try {
      identity = await getVerifiedIdentity();
    } catch (error) {
      if (error instanceof AppError && error.code === "unauthorized")
        return { destination: "/", account: null };
      throw error;
    }
    if (!identity) return { destination: "/", account: null };

    const { ensureAuthenticatedApplicationSession } =
      await import("../server/phase2/session.server");
    const { resolveAccountEntry } = await import("./state.server");
    await ensureAuthenticatedApplicationSession(
      identity.userId,
      identity.authSessionId,
      identity.displayName,
    );
    const destination =
      data === "today"
        ? await resolveAccountEntry(identity.userId, "today")
        : await resolveAccountEntry(identity.userId);
    return { destination, account: destination === "/" ? { email: identity.email ?? null } : null };
  });
