import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./integrations/supabase/auth-middleware";

export const prepareAuraDashas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((birthDetailId: string) => z.string().uuid().parse(birthDetailId))
  .handler(async ({ data, context }) => {
    const { cacheAuraDashas } = await import("./server/astrology/aura-dashas.server");
    return cacheAuraDashas(context.userId, context.appSession!.session_id, data);
  });
