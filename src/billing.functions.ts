import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import {
  optionalSupabaseIdentity,
  requireSupabaseAuth,
} from "./integrations/supabase/auth-middleware";

export const getCheckoutTerms = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .handler(async ({ context }) => {
    if (!context.identity) return { status: "sign_in" } as const;
    const { ensureAuthenticatedApplicationSession } =
      await import("./server/phase2/session.server");
    const { getAirwallexCheckoutTerms } = await import("./server/phase2/airwallex.server");
    const { userId, authSessionId, displayName } = context.identity;
    await ensureAuthenticatedApplicationSession(userId, authSessionId, displayName);
    return getAirwallexCheckoutTerms(userId);
  });

export const createAirwallexCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: boolean) => z.boolean().parse(input))
  .handler(async ({ context, data }) => {
    const { startAirwallexCheckout } = await import("./server/phase2/airwallex.server");
    return startAirwallexCheckout(context.userId, data, getRequest().url);
  });

export const getAirwallexCheckoutStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: string) => z.string().uuid().parse(input))
  .handler(async ({ context, data }) => {
    const { confirmAirwallexCheckout } = await import("./server/phase2/airwallex.server");
    return confirmAirwallexCheckout(context.userId, data);
  });
